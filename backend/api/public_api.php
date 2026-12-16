<?php
/**
 * Public Customer-Facing API
 * Serves live destinations, categories, hotels, tour packages, announcements,
 * destination reviews, review submission, and booking status lookup.
 */
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../includes/helpers.php';

$action = $_GET['action'] ?? 'bootstrap';

try {
    switch ($action) {
        case 'bootstrap':
            // 1. Active Categories
            $categories = $pdo->query(
                'SELECT category_id, slug, name, badge_label, color_hex
                 FROM categories
                 ORDER BY category_id ASC'
            )->fetchAll();

            // 2. Active Destinations joined with Category & Live Review Stats
            $destinations = $pdo->query(
                'SELECT
                    d.destination_id, d.category_id, d.name, d.short_description,
                    d.historical_background, d.cultural_significance, d.visitor_highlights,
                    d.image_url, d.municipality, d.distance_km, d.distance_label,
                    d.opening_hours, d.entrance_fee, d.best_time_to_visit,
                    d.estimated_duration, d.parking_info, d.safety_note,
                    d.map_x_percent, d.map_y_percent, d.is_featured,
                    c.slug AS category_slug, c.name AS category_name,
                    c.badge_label, c.color_hex,
                    ROUND(COALESCE(AVG(CASE WHEN r.status = "Approved" THEN r.rating END), 4.7), 1) AS avg_rating,
                    COUNT(CASE WHEN r.status = "Approved" THEN 1 END) AS review_count
                 FROM destinations d
                 INNER JOIN categories c ON d.category_id = c.category_id
                 LEFT JOIN reviews r ON d.destination_id = r.destination_id
                 WHERE d.status = "Active"
                 GROUP BY d.destination_id
                 ORDER BY d.is_featured DESC, d.destination_id ASC'
            )->fetchAll();

            // 3. Active Partner Hotels
            $hotels = $pdo->query(
                'SELECT hotel_id, name, municipality, address, rating, review_count,
                        price_per_night, tier, contact_phone, booking_url
                 FROM hotels
                 WHERE status = "Active"
                 ORDER BY rating DESC, name ASC'
            )->fetchAll();

            // 4. Destination -> Nearby Hotels mapping (M:N)
            $dhRows = $pdo->query(
                'SELECT dh.destination_id, dh.distance_km,
                        h.hotel_id, h.name, h.rating, h.review_count, h.price_per_night, h.tier, h.booking_url
                 FROM destination_hotels dh
                 INNER JOIN hotels h ON dh.hotel_id = h.hotel_id
                 WHERE h.status = "Active"
                 ORDER BY dh.distance_km ASC'
            )->fetchAll();

            $hotelsByDest = [];
            foreach ($dhRows as $row) {
                $did = (int)$row['destination_id'];
                $hotelsByDest[$did][] = $row;
            }
            foreach ($destinations as &$dest) {
                $did = (int)$dest['destination_id'];
                $dest['nearby_hotels'] = $hotelsByDest[$did] ?? array_slice($hotels, 0, 4);
            }
            unset($dest);

            // 5. Active Tour Packages & Ordered Stops
            $packages = $pdo->query(
                'SELECT package_id, title, subtitle, duration_days, base_price, budget_tier, transport_mode, is_featured
                 FROM tour_packages
                 WHERE status = "Active"
                 ORDER BY is_featured DESC, package_id ASC'
            )->fetchAll();

            $stopsRows = $pdo->query(
                'SELECT s.stop_id, s.package_id, s.destination_id, s.day_number, s.stop_order,
                        s.scheduled_time, s.activity_title, s.activity_description, s.tip,
                        d.name AS destination_name, d.image_url AS destination_image
                 FROM tour_package_stops s
                 INNER JOIN destinations d ON s.destination_id = d.destination_id
                 ORDER BY s.package_id ASC, s.day_number ASC, s.stop_order ASC'
            )->fetchAll();

            $stopsByPkg = [];
            foreach ($stopsRows as $stop) {
                $stopsByPkg[(int)$stop['package_id']][] = $stop;
            }
            foreach ($packages as &$pkg) {
                $pkg['stops'] = $stopsByPkg[(int)$pkg['package_id']] ?? [];
            }
            unset($pkg);

            // 6. Active Announcements within date window
            $announcements = $pdo->query(
                'SELECT announcement_id, title, message, type, start_date, end_date
                 FROM announcements
                 WHERE is_active = 1
                   AND (start_date IS NULL OR start_date <= CURDATE())
                   AND (end_date IS NULL OR end_date >= CURDATE())
                 ORDER BY announcement_id DESC
                 LIMIT 3'
            )->fetchAll();

            json_success([
                'categories'    => $categories,
                'destinations'  => $destinations,
                'hotels'        => $hotels,
                'tour_packages' => $packages,
                'announcements' => $announcements,
                'stats'         => [
                    'active_destinations' => count($destinations),
                    'active_hotels'       => count($hotels),
                    'active_packages'     => count($packages),
                ],
            ]);
            break;

        case 'reviews':
            $destId = isset($_GET['destination_id']) ? (int)$_GET['destination_id'] : 0;
            if ($destId <= 0) {
                json_error('Valid destination_id is required.');
            }
            $stmt = $pdo->prepare(
                'SELECT review_id, reviewer_name, rating, comment, created_at
                 FROM reviews
                 WHERE destination_id = :dest_id AND status = "Approved"
                 ORDER BY created_at DESC
                 LIMIT 30'
            );
            $stmt->execute([':dest_id' => $destId]);
            json_success(['reviews' => $stmt->fetchAll()]);
            break;

        case 'submit_review':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                json_error('Method Not Allowed', 405);
            }
            $input = read_json_body();
            $destId = (int)($input['destination_id'] ?? 0);
            $name   = clean_str($input['reviewer_name'] ?? '', 120);
            $email  = clean_str($input['reviewer_email'] ?? '', 150);
            $rating = (int)($input['rating'] ?? 0);
            $comment = clean_str($input['comment'] ?? '', 1000);

            if ($destId <= 0 || $name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                json_error('Please provide a valid destination, your name, and email address.');
            }
            if ($rating < 1 || $rating > 5) {
                json_error('Rating must be between 1 and 5 stars.');
            }
            if (strlen($comment) < 10) {
                json_error('Please write a review of at least 10 characters.');
            }

            // Verify destination exists
            $dCheck = $pdo->prepare('SELECT destination_id FROM destinations WHERE destination_id = :id AND status = "Active"');
            $dCheck->execute([':id' => $destId]);
            if (!$dCheck->fetch()) {
                json_error('Selected destination was not found.', 404);
            }

            // Link existing customer if email matches
            $cCheck = $pdo->prepare('SELECT customer_id FROM customers WHERE email = :email LIMIT 1');
            $cCheck->execute([':email' => $email]);
            $customer = $cCheck->fetch();

            $stmt = $pdo->prepare(
                'INSERT INTO reviews (destination_id, customer_id, reviewer_name, reviewer_email, rating, comment, status)
                 VALUES (:dest_id, :customer_id, :name, :email, :rating, :comment, "Pending")'
            );
            $stmt->execute([
                ':dest_id'     => $destId,
                ':customer_id' => $customer ? (int)$customer['customer_id'] : null,
                ':name'        => $name,
                ':email'       => $email,
                ':rating'      => $rating,
                ':comment'     => $comment,
            ]);

            json_success(
                ['review_id' => (int)$pdo->lastInsertId()],
                'Thank you! Your review has been submitted and is awaiting admin approval.',
                201
            );
            break;

        case 'lookup_booking':
            $reference = strtoupper(clean_str($_GET['reference'] ?? '', 20));
            $email     = clean_str($_GET['email'] ?? '', 150);

            if ($reference === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                json_error('Please enter both your Booking Reference and email address.');
            }

            $stmt = $pdo->prepare(
                'SELECT b.booking_id, b.booking_reference, b.traveler_type, b.group_size,
                        b.trip_duration_days, b.budget_tier, b.trip_type, b.travelers_count,
                        b.origin_city, b.destination_city, b.departure_date, b.return_date,
                        b.flight_class, b.travel_insurance, b.total_amount, b.booking_status,
                        b.created_at,
                        c.full_name, c.email, c.phone,
                        p.transaction_ref, p.payment_method, p.account_last4, p.payment_status, p.paid_at,
                        COALESCE(h.name, ba.custom_hotel_name) AS hotel_name,
                        ba.room_type, ba.check_in_date, ba.check_out_date
                 FROM bookings b
                 INNER JOIN customers c ON b.customer_id = c.customer_id
                 LEFT JOIN payments p ON p.payment_id = (
                     SELECT MAX(p2.payment_id) FROM payments p2 WHERE p2.booking_id = b.booking_id
                 )
                 LEFT JOIN booking_accommodations ba ON ba.booking_id = b.booking_id
                 LEFT JOIN hotels h ON h.hotel_id = ba.hotel_id
                 WHERE b.booking_reference = :ref AND LOWER(c.email) = LOWER(:email)
                 LIMIT 1'
            );
            $stmt->execute([':ref' => $reference, ':email' => $email]);
            $booking = $stmt->fetch();

            if (!$booking) {
                json_error('No booking matched that reference and email address.', 404);
            }

            $destStmt = $pdo->prepare(
                'SELECT d.destination_id, d.name, d.municipality, bd.planned_day
                 FROM booking_destinations bd
                 INNER JOIN destinations d ON bd.destination_id = d.destination_id
                 WHERE bd.booking_id = :bid
                 ORDER BY bd.planned_day ASC, d.name ASC'
            );
            $destStmt->execute([':bid' => (int)$booking['booking_id']]);
            $booking['destinations'] = $destStmt->fetchAll();

            json_success(['booking' => $booking]);
            break;

        default:
            json_error('Unknown public API action.', 400);
    }
} catch (PDOException $e) {
    error_log('public_api error: ' . $e->getMessage());
    json_error('A server database error occurred while processing your request.', 500);
}
