<?php
/**
 * Admin Side REST API (Session + CSRF + RBAC Protected)
 * Supports: Dashboard, Bookings, Payments, Destinations, Categories, Hotels,
 * Tour Packages & Stops, Customers, Reviews, Announcements, Admins/Roles, Reports, and CSV Export.
 */
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../includes/auth.php';

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

try {
    switch ($action) {
        // ====================================================================
        // 1. DASHBOARD OVERVIEW
        // ====================================================================
        case 'dashboard':
            $admin = require_admin($pdo);

            $kpis = $pdo->query(
                'SELECT
                    (SELECT COUNT(*) FROM bookings) AS total_bookings,
                    (SELECT COUNT(*) FROM bookings WHERE booking_status = "Pending") AS pending_bookings,
                    (SELECT COUNT(*) FROM bookings WHERE booking_status = "Confirmed") AS confirmed_bookings,
                    (SELECT COUNT(*) FROM customers) AS total_customers,
                    (SELECT COUNT(*) FROM destinations WHERE status = "Active") AS active_destinations,
                    (SELECT COUNT(*) FROM reviews WHERE status = "Pending") AS pending_reviews,
                    (SELECT COUNT(*) FROM announcements WHERE is_active = 1) AS active_announcements,
                    (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE payment_status = "Paid") AS paid_revenue,
                    (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE payment_status = "Pending") AS pending_revenue'
            )->fetch();

            $bookingStatuses = $pdo->query(
                'SELECT booking_status, COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS amount
                 FROM bookings
                 GROUP BY booking_status'
            )->fetchAll();

            $monthlyRevenue = $pdo->query(
                'SELECT revenue_month, total_bookings, paid_revenue, pending_revenue, refunded_amount
                 FROM vw_monthly_revenue
                 ORDER BY revenue_month ASC
                 LIMIT 12'
            )->fetchAll();

            $topDestinations = $pdo->query(
                'SELECT destination_id, name, category_name, color_hex, avg_rating, approved_reviews, total_bookings
                 FROM vw_destination_stats
                 ORDER BY total_bookings DESC, avg_rating DESC
                 LIMIT 6'
            )->fetchAll();

            $recentBookings = $pdo->query(
                'SELECT * FROM vw_booking_summary
                 ORDER BY created_at DESC
                 LIMIT 8'
            )->fetchAll();

            $recentLogs = $pdo->query(
                'SELECT l.log_id, l.action, l.entity_type, l.entity_id, l.details, l.created_at,
                        COALESCE(a.full_name, "System") AS admin_name
                 FROM admin_activity_logs l
                 LEFT JOIN admins a ON l.admin_id = a.admin_id
                 ORDER BY l.created_at DESC
                 LIMIT 10'
            )->fetchAll();

            json_success([
                'kpis'             => $kpis,
                'booking_statuses' => $bookingStatuses,
                'monthly_revenue'  => $monthlyRevenue,
                'top_destinations' => $topDestinations,
                'recent_bookings'  => $recentBookings,
                'recent_logs'      => $recentLogs,
            ]);
            break;

        // ====================================================================
        // 2. BOOKING MANAGEMENT
        // ====================================================================
        case 'list_bookings':
            require_admin($pdo, 'can_manage_bookings');
            $status = clean_str($_GET['status'] ?? '', 20);
            $search = clean_str($_GET['search'] ?? '', 100);

            $sql = 'SELECT * FROM vw_booking_summary WHERE 1=1';
            $params = [];
            if ($status !== '' && $status !== 'All') {
                $sql .= ' AND booking_status = :status';
                $params[':status'] = $status;
            }
            if ($search !== '') {
                $sql .= ' AND (booking_reference LIKE :s1 OR customer_name LIKE :s2 OR customer_email LIKE :s3)';
                $like = '%' . $search . '%';
                $params[':s1'] = $like;
                $params[':s2'] = $like;
                $params[':s3'] = $like;
            }
            $sql .= ' ORDER BY created_at DESC LIMIT 200';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            json_success(['bookings' => $stmt->fetchAll()]);
            break;

        case 'get_booking':
            require_admin($pdo, 'can_manage_bookings');
            $id = (int)($_GET['id'] ?? 0);
            if ($id <= 0) json_error('Valid booking ID required.');

            $stmt = $pdo->prepare(
                'SELECT b.*, c.full_name, c.email, c.phone, c.dob, c.gender, c.nationality,
                        c.passport_number, c.passport_expiry,
                        tp.title AS package_title,
                        a.full_name AS managed_by_name
                 FROM bookings b
                 INNER JOIN customers c ON b.customer_id = c.customer_id
                 LEFT JOIN tour_packages tp ON b.package_id = tp.package_id
                 LEFT JOIN admins a ON b.managed_by_admin_id = a.admin_id
                 WHERE b.booking_id = :id LIMIT 1'
            );
            $stmt->execute([':id' => $id]);
            $booking = $stmt->fetch();
            if (!$booking) json_error('Booking not found.', 404);

            $dStmt = $pdo->prepare(
                'SELECT d.destination_id, d.name, d.municipality, d.entrance_fee, bd.planned_day
                 FROM booking_destinations bd
                 INNER JOIN destinations d ON bd.destination_id = d.destination_id
                 WHERE bd.booking_id = :id
                 ORDER BY bd.planned_day ASC, d.name ASC'
            );
            $dStmt->execute([':id' => $id]);
            $booking['destinations'] = $dStmt->fetchAll();

            $accStmt = $pdo->prepare(
                'SELECT ba.*, h.name AS hotel_name
                 FROM booking_accommodations ba
                 LEFT JOIN hotels h ON ba.hotel_id = h.hotel_id
                 WHERE ba.booking_id = :id LIMIT 1'
            );
            $accStmt->execute([':id' => $id]);
            $booking['accommodation'] = $accStmt->fetch() ?: null;

            $payStmt = $pdo->prepare(
                'SELECT p.*, a.full_name AS verified_by_name
                 FROM payments p
                 LEFT JOIN admins a ON p.verified_by_admin_id = a.admin_id
                 WHERE p.booking_id = :id
                 ORDER BY p.created_at DESC'
            );
            $payStmt->execute([':id' => $id]);
            $booking['payments'] = $payStmt->fetchAll();

            json_success(['booking' => $booking]);
            break;

        case 'update_booking':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_bookings', true);
            $input = read_json_body();
            $id = (int)($input['booking_id'] ?? 0);
            $status = clean_str($input['booking_status'] ?? '', 20);
            $notes = clean_str($input['admin_notes'] ?? '', 1000);

            if ($id <= 0 || !in_array($status, ['Pending', 'Confirmed', 'Completed', 'Cancelled'], true)) {
                json_error('Valid booking ID and status are required.');
            }

            $stmt = $pdo->prepare(
                'UPDATE bookings
                 SET booking_status = :status, admin_notes = :notes, managed_by_admin_id = :aid
                 WHERE booking_id = :id'
            );
            $stmt->execute([
                ':status' => $status,
                ':notes'  => $notes !== '' ? $notes : null,
                ':aid'    => (int)$admin['admin_id'],
                ':id'     => $id,
            ]);

            log_admin_action($pdo, (int)$admin['admin_id'], 'UPDATE_BOOKING_STATUS', 'booking', $id, "Set booking #{$id} status to {$status}.");
            json_success([], 'Booking updated successfully.');
            break;

        case 'delete_booking':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_bookings', true);
            $input = read_json_body();
            $id = (int)($input['booking_id'] ?? 0);
            if ($id <= 0) json_error('Valid booking ID required.');

            $stmt = $pdo->prepare('DELETE FROM bookings WHERE booking_id = :id');
            $stmt->execute([':id' => $id]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'DELETE_BOOKING', 'booking', $id, "Deleted booking #{$id}.");
            json_success([], 'Booking deleted.');
            break;

        // ====================================================================
        // 3. PAYMENT MANAGEMENT
        // ====================================================================
        case 'list_payments':
            require_admin($pdo, 'can_manage_bookings');
            $status = clean_str($_GET['status'] ?? '', 20);
            $sql = 'SELECT p.*, b.booking_reference, b.booking_status, c.full_name AS customer_name, c.email AS customer_email,
                           a.full_name AS verified_by_name
                    FROM payments p
                    INNER JOIN bookings b ON p.booking_id = b.booking_id
                    INNER JOIN customers c ON b.customer_id = c.customer_id
                    LEFT JOIN admins a ON p.verified_by_admin_id = a.admin_id
                    WHERE 1=1';
            $params = [];
            if ($status !== '' && $status !== 'All') {
                $sql .= ' AND p.payment_status = :status';
                $params[':status'] = $status;
            }
            $sql .= ' ORDER BY p.created_at DESC LIMIT 200';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            json_success(['payments' => $stmt->fetchAll()]);
            break;

        case 'update_payment':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_bookings', true);
            $input = read_json_body();
            $id = (int)($input['payment_id'] ?? 0);
            $status = clean_str($input['payment_status'] ?? '', 20);
            $autoConfirm = !empty($input['auto_confirm_booking']);

            if ($id <= 0 || !in_array($status, ['Pending', 'Paid', 'Failed', 'Refunded'], true)) {
                json_error('Valid payment ID and status are required.');
            }

            $pdo->beginTransaction();
            $pRow = $pdo->prepare('SELECT booking_id, transaction_ref FROM payments WHERE payment_id = :id LIMIT 1');
            $pRow->execute([':id' => $id]);
            $payment = $pRow->fetch();
            if (!$payment) {
                $pdo->rollBack();
                json_error('Payment record not found.', 404);
            }

            $stmt = $pdo->prepare(
                'UPDATE payments
                 SET payment_status = :status,
                     paid_at = CASE WHEN :status_check = "Paid" THEN COALESCE(paid_at, NOW()) ELSE paid_at END,
                     verified_by_admin_id = :aid
                 WHERE payment_id = :id'
            );
            $stmt->execute([
                ':status'       => $status,
                ':status_check' => $status,
                ':aid'          => (int)$admin['admin_id'],
                ':id'           => $id,
            ]);

            if ($status === 'Paid' && $autoConfirm) {
                $bUpd = $pdo->prepare(
                    'UPDATE bookings
                     SET booking_status = "Confirmed", managed_by_admin_id = :aid
                     WHERE booking_id = :bid AND booking_status = "Pending"'
                );
                $bUpd->execute([':aid' => (int)$admin['admin_id'], ':bid' => (int)$payment['booking_id']]);
            }

            $pdo->commit();
            log_admin_action($pdo, (int)$admin['admin_id'], 'UPDATE_PAYMENT_STATUS', 'payment', $id, "Marked {$payment['transaction_ref']} as {$status}.");
            json_success([], 'Payment status updated.');
            break;

        // ====================================================================
        // 4. DESTINATIONS & CATEGORIES MANAGEMENT
        // ====================================================================
        case 'list_destinations':
            require_admin($pdo, 'can_manage_tours');
            $destinations = $pdo->query(
                'SELECT d.*, c.name AS category_name, c.slug AS category_slug, c.color_hex,
                        COALESCE(s.avg_rating, 4.7) AS avg_rating,
                        COALESCE(s.approved_reviews, 0) AS approved_reviews,
                        COALESCE(s.total_bookings, 0) AS total_bookings
                 FROM destinations d
                 INNER JOIN categories c ON d.category_id = c.category_id
                 LEFT JOIN vw_destination_stats s ON d.destination_id = s.destination_id
                 ORDER BY d.destination_id ASC'
            )->fetchAll();
            $categories = $pdo->query('SELECT * FROM categories ORDER BY category_id ASC')->fetchAll();
            json_success(['destinations' => $destinations, 'categories' => $categories]);
            break;

        case 'save_destination':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_tours', true);
            $in = read_json_body();

            $id           = (int)($in['destination_id'] ?? 0);
            $categoryId   = (int)($in['category_id'] ?? 0);
            $name         = clean_str($in['name'] ?? '', 120);
            $shortDesc    = clean_str($in['short_description'] ?? '', 255);
            $history      = clean_str($in['historical_background'] ?? '', 4000);
            $culture      = clean_str($in['cultural_significance'] ?? '', 4000);
            $highlights   = clean_str($in['visitor_highlights'] ?? '', 4000);
            $imageUrl     = clean_str($in['image_url'] ?? '../images/vigan-heritage-village.png', 255);
            $municipality = clean_str($in['municipality'] ?? 'Vigan City', 80);
            $distanceKm   = max(0, (float)($in['distance_km'] ?? 0));
            $distanceLbl  = clean_str($in['distance_label'] ?? "{$distanceKm} km from Vigan", 120);
            $hours        = clean_str($in['opening_hours'] ?? '8:00 AM – 5:00 PM', 80);
            $entranceFee  = max(0, (float)($in['entrance_fee'] ?? 0));
            $bestTime     = clean_str($in['best_time_to_visit'] ?? 'Morning (7–10 AM)', 120);
            $estDuration  = clean_str($in['estimated_duration'] ?? '1–2 hours', 50);
            $parking      = clean_str($in['parking_info'] ?? 'Available nearby', 120);
            $safety       = clean_str($in['safety_note'] ?? 'Follow local tourism guidelines and stay hydrated.', 255);
            $mapX         = max(0, min(100, (float)($in['map_x_percent'] ?? 43)));
            $mapY         = max(0, min(100, (float)($in['map_y_percent'] ?? 30)));
            $isFeatured   = !empty($in['is_featured']) ? 1 : 0;
            $status       = in_array($in['status'] ?? 'Active', ['Active', 'Inactive'], true) ? $in['status'] : 'Active';

            if ($name === '' || $categoryId <= 0 || $shortDesc === '') {
                json_error('Destination name, category, and short description are required.');
            }
            if ($history === '') $history = $shortDesc;
            if ($culture === '') $culture = $shortDesc;
            if ($highlights === '') $highlights = $shortDesc;

            if ($id > 0) {
                $stmt = $pdo->prepare(
                    'UPDATE destinations SET
                        category_id = :cat, name = :name, short_description = :sd,
                        historical_background = :hb, cultural_significance = :cs, visitor_highlights = :vh,
                        image_url = :img, municipality = :mun, distance_km = :dkm, distance_label = :dlbl,
                        opening_hours = :hrs, entrance_fee = :fee, best_time_to_visit = :bt,
                        estimated_duration = :dur, parking_info = :park, safety_note = :safe,
                        map_x_percent = :mx, map_y_percent = :my, is_featured = :feat, status = :st
                     WHERE destination_id = :id'
                );
                $stmt->execute([
                    ':cat' => $categoryId, ':name' => $name, ':sd' => $shortDesc,
                    ':hb' => $history, ':cs' => $culture, ':vh' => $highlights,
                    ':img' => $imageUrl, ':mun' => $municipality, ':dkm' => $distanceKm, ':dlbl' => $distanceLbl,
                    ':hrs' => $hours, ':fee' => $entranceFee, ':bt' => $bestTime,
                    ':dur' => $estDuration, ':park' => $parking, ':safe' => $safety,
                    ':mx' => $mapX, ':my' => $mapY, ':feat' => $isFeatured, ':st' => $status, ':id' => $id,
                ]);
                log_admin_action($pdo, (int)$admin['admin_id'], 'UPDATE_DESTINATION', 'destination', $id, "Updated destination: {$name}.");
                json_success(['destination_id' => $id], 'Destination updated.');
            } else {
                $stmt = $pdo->prepare(
                    'INSERT INTO destinations (
                        category_id, name, short_description, historical_background,
                        cultural_significance, visitor_highlights, image_url, municipality,
                        distance_km, distance_label, opening_hours, entrance_fee,
                        best_time_to_visit, estimated_duration, parking_info, safety_note,
                        map_x_percent, map_y_percent, is_featured, status
                     ) VALUES (
                        :cat, :name, :sd, :hb, :cs, :vh, :img, :mun,
                        :dkm, :dlbl, :hrs, :fee, :bt, :dur, :park, :safe,
                        :mx, :my, :feat, :st
                     )'
                );
                $stmt->execute([
                    ':cat' => $categoryId, ':name' => $name, ':sd' => $shortDesc,
                    ':hb' => $history, ':cs' => $culture, ':vh' => $highlights,
                    ':img' => $imageUrl, ':mun' => $municipality, ':dkm' => $distanceKm, ':dlbl' => $distanceLbl,
                    ':hrs' => $hours, ':fee' => $entranceFee, ':bt' => $bestTime,
                    ':dur' => $estDuration, ':park' => $parking, ':safe' => $safety,
                    ':mx' => $mapX, ':my' => $mapY, ':feat' => $isFeatured, ':st' => $status,
                ]);
                $newId = (int)$pdo->lastInsertId();
                log_admin_action($pdo, (int)$admin['admin_id'], 'CREATE_DESTINATION', 'destination', $newId, "Added destination: {$name}.");
                json_success(['destination_id' => $newId], 'Destination created.', 201);
            }
            break;

        case 'delete_destination':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_tours', true);
            $id = (int)(read_json_body()['destination_id'] ?? 0);
            if ($id <= 0) json_error('Valid destination ID required.');

            // Prevent orphan integrity error if referenced by bookings/packages; offer deactivation
            $refCount = (int)$pdo->query("SELECT COUNT(*) FROM booking_destinations WHERE destination_id = {$id}")->fetchColumn()
                      + (int)$pdo->query("SELECT COUNT(*) FROM tour_package_stops WHERE destination_id = {$id}")->fetchColumn();
            if ($refCount > 0) {
                $upd = $pdo->prepare('UPDATE destinations SET status = "Inactive" WHERE destination_id = :id');
                $upd->execute([':id' => $id]);
                log_admin_action($pdo, (int)$admin['admin_id'], 'DEACTIVATE_DESTINATION', 'destination', $id, "Deactivated destination #{$id} (referenced by existing bookings/packages).");
                json_success([], 'Destination is referenced in existing bookings or tour routes, so it was set to Inactive instead of permanently deleted.');
            }
            $stmt = $pdo->prepare('DELETE FROM destinations WHERE destination_id = :id');
            $stmt->execute([':id' => $id]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'DELETE_DESTINATION', 'destination', $id, "Deleted destination #{$id}.");
            json_success([], 'Destination deleted.');
            break;

        // ====================================================================
        // 5. HOTELS MANAGEMENT
        // ====================================================================
        case 'list_hotels':
            require_admin($pdo, 'can_manage_tours');
            $hotels = $pdo->query(
                'SELECT h.*, GROUP_CONCAT(dh.destination_id ORDER BY dh.destination_id) AS linked_dest_ids
                 FROM hotels h
                 LEFT JOIN destination_hotels dh ON h.hotel_id = dh.hotel_id
                 GROUP BY h.hotel_id
                 ORDER BY h.hotel_id ASC'
            )->fetchAll();
            json_success(['hotels' => $hotels]);
            break;

        case 'save_hotel':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_tours', true);
            $in = read_json_body();

            $id       = (int)($in['hotel_id'] ?? 0);
            $name     = clean_str($in['name'] ?? '', 150);
            $mun      = clean_str($in['municipality'] ?? 'Vigan City', 80);
            $address  = clean_str($in['address'] ?? '', 255);
            $rating   = max(0, min(10, (float)($in['rating'] ?? 8.5)));
            $revCount = max(0, (int)($in['review_count'] ?? 0));
            $price    = max(0, (float)($in['price_per_night'] ?? 2000));
            $tier     = in_array($in['tier'] ?? 'Mid-Range', ['Budget', 'Mid-Range', 'Premium', 'Luxury'], true) ? $in['tier'] : 'Mid-Range';
            $phone    = clean_str($in['contact_phone'] ?? '', 30);
            $url      = clean_str($in['booking_url'] ?? '', 500);
            $status   = in_array($in['status'] ?? 'Active', ['Active', 'Inactive'], true) ? $in['status'] : 'Active';
            $destIds  = is_array($in['destination_ids'] ?? null) ? $in['destination_ids'] : [];

            if ($name === '' || $address === '') {
                json_error('Hotel name and address are required.');
            }

            $pdo->beginTransaction();
            if ($id > 0) {
                $stmt = $pdo->prepare(
                    'UPDATE hotels SET name = :name, municipality = :mun, address = :addr, rating = :rat,
                        review_count = :rc, price_per_night = :price, tier = :tier,
                        contact_phone = :phone, booking_url = :url, status = :st
                     WHERE hotel_id = :id'
                );
                $stmt->execute([
                    ':name' => $name, ':mun' => $mun, ':addr' => $address, ':rat' => $rating,
                    ':rc' => $revCount, ':price' => $price, ':tier' => $tier,
                    ':phone' => $phone ?: null, ':url' => $url ?: null, ':st' => $status, ':id' => $id,
                ]);
                $hotelId = $id;
            } else {
                $stmt = $pdo->prepare(
                    'INSERT INTO hotels (name, municipality, address, rating, review_count, price_per_night, tier, contact_phone, booking_url, status)
                     VALUES (:name, :mun, :addr, :rat, :rc, :price, :tier, :phone, :url, :st)'
                );
                $stmt->execute([
                    ':name' => $name, ':mun' => $mun, ':addr' => $address, ':rat' => $rating,
                    ':rc' => $revCount, ':price' => $price, ':tier' => $tier,
                    ':phone' => $phone ?: null, ':url' => $url ?: null, ':st' => $status,
                ]);
                $hotelId = (int)$pdo->lastInsertId();
            }

            if (array_key_exists('destination_ids', $in)) {
                $del = $pdo->prepare('DELETE FROM destination_hotels WHERE hotel_id = :hid');
                $del->execute([':hid' => $hotelId]);
                $ins = $pdo->prepare('INSERT IGNORE INTO destination_hotels (destination_id, hotel_id, distance_km) VALUES (:did, :hid, 1.50)');
                foreach ($destIds as $did) {
                    if ((int)$did > 0) {
                        $ins->execute([':did' => (int)$did, ':hid' => $hotelId]);
                    }
                }
            }

            $pdo->commit();
            log_admin_action($pdo, (int)$admin['admin_id'], $id > 0 ? 'UPDATE_HOTEL' : 'CREATE_HOTEL', 'hotel', $hotelId, "Saved hotel: {$name}.");
            json_success(['hotel_id' => $hotelId], 'Hotel saved successfully.');
            break;

        case 'delete_hotel':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_tours', true);
            $id = (int)(read_json_body()['hotel_id'] ?? 0);
            if ($id <= 0) json_error('Valid hotel ID required.');
            $stmt = $pdo->prepare('DELETE FROM hotels WHERE hotel_id = :id');
            $stmt->execute([':id' => $id]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'DELETE_HOTEL', 'hotel', $id, "Deleted hotel #{$id}.");
            json_success([], 'Hotel deleted.');
            break;

        // ====================================================================
        // 6. TOUR PACKAGES & ITINERARY STOPS MANAGEMENT
        // ====================================================================
        case 'list_packages':
            require_admin($pdo, 'can_manage_tours');
            $packages = $pdo->query(
                'SELECT tp.*, a.full_name AS creator_name
                 FROM tour_packages tp
                 LEFT JOIN admins a ON tp.created_by = a.admin_id
                 ORDER BY tp.is_featured DESC, tp.package_id ASC'
            )->fetchAll();
            $stops = $pdo->query(
                'SELECT s.*, d.name AS destination_name
                 FROM tour_package_stops s
                 INNER JOIN destinations d ON s.destination_id = d.destination_id
                 ORDER BY s.package_id ASC, s.day_number ASC, s.stop_order ASC'
            )->fetchAll();
            $byPkg = [];
            foreach ($stops as $s) {
                $byPkg[(int)$s['package_id']][] = $s;
            }
            foreach ($packages as &$p) {
                $p['stops'] = $byPkg[(int)$p['package_id']] ?? [];
            }
            unset($p);
            json_success(['packages' => $packages]);
            break;

        case 'save_package':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_tours', true);
            $in = read_json_body();

            $id       = (int)($in['package_id'] ?? 0);
            $title    = clean_str($in['title'] ?? '', 150);
            $subtitle = clean_str($in['subtitle'] ?? '', 255);
            $days     = max(1, min(14, (int)($in['duration_days'] ?? 1)));
            $price    = max(0, (float)($in['base_price'] ?? 0));
            $tier     = in_array($in['budget_tier'] ?? 'Mid-Range', ['Budget', 'Mid-Range', 'Premium', 'Luxury'], true) ? $in['budget_tier'] : 'Mid-Range';
            $mode     = in_array($in['transport_mode'] ?? 'Tricycle', ['Tricycle', 'Kalesa', 'Van', 'Mixed'], true) ? $in['transport_mode'] : 'Tricycle';
            $featured = !empty($in['is_featured']) ? 1 : 0;
            $status   = in_array($in['status'] ?? 'Active', ['Active', 'Inactive'], true) ? $in['status'] : 'Active';
            $stops    = is_array($in['stops'] ?? null) ? $in['stops'] : null;

            if ($title === '' || $subtitle === '') {
                json_error('Tour package title and subtitle are required.');
            }

            $pdo->beginTransaction();
            if ($featured === 1) {
                $pdo->exec('UPDATE tour_packages SET is_featured = 0');
            }
            if ($id > 0) {
                $stmt = $pdo->prepare(
                    'UPDATE tour_packages SET title = :t, subtitle = :s, duration_days = :d, base_price = :p,
                        budget_tier = :tier, transport_mode = :m, is_featured = :f, status = :st
                     WHERE package_id = :id'
                );
                $stmt->execute([
                    ':t' => $title, ':s' => $subtitle, ':d' => $days, ':p' => $price,
                    ':tier' => $tier, ':m' => $mode, ':f' => $featured, ':st' => $status, ':id' => $id,
                ]);
                $pkgId = $id;
            } else {
                $stmt = $pdo->prepare(
                    'INSERT INTO tour_packages (title, subtitle, duration_days, base_price, budget_tier, transport_mode, is_featured, status, created_by)
                     VALUES (:t, :s, :d, :p, :tier, :m, :f, :st, :cb)'
                );
                $stmt->execute([
                    ':t' => $title, ':s' => $subtitle, ':d' => $days, ':p' => $price,
                    ':tier' => $tier, ':m' => $mode, ':f' => $featured, ':st' => $status, ':cb' => (int)$admin['admin_id'],
                ]);
                $pkgId = (int)$pdo->lastInsertId();
            }

            if ($stops !== null) {
                $pdo->prepare('DELETE FROM tour_package_stops WHERE package_id = :pid')->execute([':pid' => $pkgId]);
                $insStop = $pdo->prepare(
                    'INSERT INTO tour_package_stops (package_id, destination_id, day_number, stop_order, scheduled_time, activity_title, activity_description, tip)
                     VALUES (:pid, :did, :day, :ord, :time, :title, :desc, :tip)'
                );
                foreach ($stops as $idx => $s) {
                    $did = (int)($s['destination_id'] ?? 0);
                    if ($did <= 0) continue;
                    $insStop->execute([
                        ':pid'   => $pkgId,
                        ':did'   => $did,
                        ':day'   => max(1, (int)($s['day_number'] ?? 1)),
                        ':ord'   => max(1, (int)($s['stop_order'] ?? ($idx + 1))),
                        ':time'  => clean_str($s['scheduled_time'] ?? '9:00 AM', 20),
                        ':title' => clean_str($s['activity_title'] ?? 'Destination Visit', 150),
                        ':desc'  => clean_str($s['activity_description'] ?? '', 255),
                        ':tip'   => clean_str($s['tip'] ?? '', 255) ?: null,
                    ]);
                }
            }

            $pdo->commit();
            log_admin_action($pdo, (int)$admin['admin_id'], $id > 0 ? 'UPDATE_PACKAGE' : 'CREATE_PACKAGE', 'package', $pkgId, "Saved tour package: {$title}.");
            json_success(['package_id' => $pkgId], 'Tour package saved.');
            break;

        case 'delete_package':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_tours', true);
            $id = (int)(read_json_body()['package_id'] ?? 0);
            if ($id <= 0) json_error('Valid package ID required.');
            $pdo->prepare('DELETE FROM tour_packages WHERE package_id = :id')->execute([':id' => $id]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'DELETE_PACKAGE', 'package', $id, "Deleted tour package #{$id}.");
            json_success([], 'Tour package deleted.');
            break;

        // ====================================================================
        // 7. USER (CUSTOMER) MANAGEMENT
        // ====================================================================
        case 'list_customers':
            require_admin($pdo, 'can_manage_bookings');
            $search = clean_str($_GET['search'] ?? '', 100);
            $sql = 'SELECT c.*,
                           COUNT(DISTINCT b.booking_id) AS bookings_count,
                           COALESCE(SUM(CASE WHEN p.payment_status = "Paid" THEN p.amount ELSE 0 END), 0) AS total_spent
                    FROM customers c
                    LEFT JOIN bookings b ON c.customer_id = b.customer_id
                    LEFT JOIN payments p ON b.booking_id = p.booking_id
                    WHERE 1=1';
            $params = [];
            if ($search !== '') {
                $sql .= ' AND (c.full_name LIKE :s1 OR c.email LIKE :s2 OR c.nationality LIKE :s3)';
                $like = '%' . $search . '%';
                $params[':s1'] = $like;
                $params[':s2'] = $like;
                $params[':s3'] = $like;
            }
            $sql .= ' GROUP BY c.customer_id ORDER BY c.created_at DESC LIMIT 200';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            json_success(['customers' => $stmt->fetchAll()]);
            break;

        case 'update_customer':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_bookings', true);
            $in = read_json_body();
            $id = (int)($in['customer_id'] ?? 0);
            $status = clean_str($in['account_status'] ?? 'Active', 20);
            $fullName = clean_str($in['full_name'] ?? '', 150);
            $phone = clean_str($in['phone'] ?? '', 30);
            $nationality = clean_str($in['nationality'] ?? '', 80);

            if ($id <= 0 || !in_array($status, ['Active', 'Suspended', 'Archived'], true)) {
                json_error('Valid customer ID and account status required.');
            }
            $stmt = $pdo->prepare(
                'UPDATE customers
                 SET account_status = :st,
                     full_name = CASE WHEN :fn != "" THEN :fn2 ELSE full_name END,
                     phone = CASE WHEN :ph != "" THEN :ph2 ELSE phone END,
                     nationality = CASE WHEN :nat != "" THEN :nat2 ELSE nationality END
                 WHERE customer_id = :id'
            );
            $stmt->execute([
                ':st' => $status, ':fn' => $fullName, ':fn2' => $fullName,
                ':ph' => $phone, ':ph2' => $phone, ':nat' => $nationality, ':nat2' => $nationality, ':id' => $id,
            ]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'UPDATE_CUSTOMER', 'customer', $id, "Updated customer #{$id} (status: {$status}).");
            json_success([], 'Customer account updated.');
            break;

        // ====================================================================
        // 8. REVIEW & FEEDBACK MODERATION
        // ====================================================================
        case 'list_reviews':
            require_admin($pdo, 'can_manage_reviews');
            $status = clean_str($_GET['status'] ?? '', 20);
            $sql = 'SELECT r.*, d.name AS destination_name, a.full_name AS moderator_name
                    FROM reviews r
                    INNER JOIN destinations d ON r.destination_id = d.destination_id
                    LEFT JOIN admins a ON r.moderated_by_admin_id = a.admin_id
                    WHERE 1=1';
            $params = [];
            if ($status !== '' && $status !== 'All') {
                $sql .= ' AND r.status = :status';
                $params[':status'] = $status;
            }
            $sql .= ' ORDER BY r.created_at DESC LIMIT 200';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            json_success(['reviews' => $stmt->fetchAll()]);
            break;

        case 'moderate_review':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_reviews', true);
            $in = read_json_body();
            $id = (int)($in['review_id'] ?? 0);
            $status = clean_str($in['status'] ?? '', 20);
            if ($id <= 0 || !in_array($status, ['Pending', 'Approved', 'Hidden'], true)) {
                json_error('Valid review ID and moderation status required.');
            }
            $stmt = $pdo->prepare('UPDATE reviews SET status = :st, moderated_by_admin_id = :aid WHERE review_id = :id');
            $stmt->execute([':st' => $status, ':aid' => (int)$admin['admin_id'], ':id' => $id]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'MODERATE_REVIEW', 'review', $id, "Set review #{$id} status to {$status}.");
            json_success([], 'Review status updated.');
            break;

        case 'delete_review':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_reviews', true);
            $id = (int)(read_json_body()['review_id'] ?? 0);
            if ($id <= 0) json_error('Valid review ID required.');
            $pdo->prepare('DELETE FROM reviews WHERE review_id = :id')->execute([':id' => $id]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'DELETE_REVIEW', 'review', $id, "Deleted review #{$id}.");
            json_success([], 'Review deleted.');
            break;

        // ====================================================================
        // 9. CONTENT MANAGEMENT (ANNOUNCEMENTS)
        // ====================================================================
        case 'list_announcements':
            require_admin($pdo, 'can_manage_reviews');
            $rows = $pdo->query(
                'SELECT an.*, a.full_name AS creator_name
                 FROM announcements an
                 LEFT JOIN admins a ON an.created_by_admin_id = a.admin_id
                 ORDER BY an.announcement_id DESC'
            )->fetchAll();
            json_success(['announcements' => $rows]);
            break;

        case 'save_announcement':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_reviews', true);
            $in = read_json_body();
            $id        = (int)($in['announcement_id'] ?? 0);
            $title     = clean_str($in['title'] ?? '', 150);
            $message   = clean_str($in['message'] ?? '', 1000);
            $type      = in_array($in['type'] ?? 'Info', ['Info', 'Advisory', 'Promo', 'Event'], true) ? $in['type'] : 'Info';
            $startDate = is_valid_date($in['start_date'] ?? '') ? $in['start_date'] : null;
            $endDate   = is_valid_date($in['end_date'] ?? '') ? $in['end_date'] : null;
            $isActive  = !empty($in['is_active']) ? 1 : 0;

            if ($title === '' || $message === '') {
                json_error('Announcement title and message are required.');
            }
            if ($id > 0) {
                $stmt = $pdo->prepare(
                    'UPDATE announcements SET title = :t, message = :m, type = :tp, start_date = :sd, end_date = :ed, is_active = :act
                     WHERE announcement_id = :id'
                );
                $stmt->execute([':t' => $title, ':m' => $message, ':tp' => $type, ':sd' => $startDate, ':ed' => $endDate, ':act' => $isActive, ':id' => $id]);
                log_admin_action($pdo, (int)$admin['admin_id'], 'UPDATE_ANNOUNCEMENT', 'announcement', $id, "Updated announcement: {$title}.");
                json_success(['announcement_id' => $id], 'Announcement updated.');
            } else {
                $stmt = $pdo->prepare(
                    'INSERT INTO announcements (title, message, type, start_date, end_date, is_active, created_by_admin_id)
                     VALUES (:t, :m, :tp, :sd, :ed, :act, :aid)'
                );
                $stmt->execute([':t' => $title, ':m' => $message, ':tp' => $type, ':sd' => $startDate, ':ed' => $endDate, ':act' => $isActive, ':aid' => (int)$admin['admin_id']]);
                $newId = (int)$pdo->lastInsertId();
                log_admin_action($pdo, (int)$admin['admin_id'], 'CREATE_ANNOUNCEMENT', 'announcement', $newId, "Published announcement: {$title}.");
                json_success(['announcement_id' => $newId], 'Announcement published.', 201);
            }
            break;

        case 'delete_announcement':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $admin = require_admin($pdo, 'can_manage_reviews', true);
            $id = (int)(read_json_body()['announcement_id'] ?? 0);
            if ($id <= 0) json_error('Valid announcement ID required.');
            $pdo->prepare('DELETE FROM announcements WHERE announcement_id = :id')->execute([':id' => $id]);
            log_admin_action($pdo, (int)$admin['admin_id'], 'DELETE_ANNOUNCEMENT', 'announcement', $id, "Deleted announcement #{$id}.");
            json_success([], 'Announcement deleted.');
            break;

        // ====================================================================
        // 10. ADMIN ACCOUNT & RBAC MANAGEMENT
        // ====================================================================
        case 'list_admins':
            require_admin($pdo, 'can_manage_admins');
            $admins = $pdo->query(
                'SELECT a.admin_id, a.role_id, a.username, a.full_name, a.email, a.status, a.last_login_at, a.created_at,
                        r.role_name
                 FROM admins a
                 INNER JOIN admin_roles r ON a.role_id = r.role_id
                 ORDER BY a.admin_id ASC'
            )->fetchAll();
            $roles = $pdo->query('SELECT * FROM admin_roles ORDER BY role_id ASC')->fetchAll();
            json_success(['admins' => $admins, 'roles' => $roles]);
            break;

        case 'save_admin':
            if ($method !== 'POST') json_error('Method Not Allowed', 405);
            $current = require_admin($pdo, 'can_manage_admins', true);
            $in = read_json_body();

            $id       = (int)($in['admin_id'] ?? 0);
            $roleId   = (int)($in['role_id'] ?? 0);
            $username = clean_str($in['username'] ?? '', 50);
            $fullName = clean_str($in['full_name'] ?? '', 120);
            $email    = strtolower(clean_str($in['email'] ?? '', 150));
            $password = (string)($in['password'] ?? '');
            $status   = in_array($in['status'] ?? 'Active', ['Active', 'Inactive', 'Suspended'], true) ? $in['status'] : 'Active';

            if ($roleId <= 0 || $username === '' || $fullName === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                json_error('Role, username, full name, and valid email are required.');
            }
            if ($id === (int)$current['admin_id'] && $status !== 'Active') {
                json_error('You cannot deactivate your own active Super Admin session.');
            }

            if ($id > 0) {
                if ($password !== '') {
                    if (strlen($password) < 6) json_error('New password must be at least 6 characters.');
                    $stmt = $pdo->prepare(
                        'UPDATE admins SET role_id = :rid, username = :u, full_name = :fn, email = :em, password_hash = :ph, status = :st
                         WHERE admin_id = :id'
                    );
                    $stmt->execute([':rid' => $roleId, ':u' => $username, ':fn' => $fullName, ':em' => $email, ':ph' => password_hash($password, PASSWORD_BCRYPT), ':st' => $status, ':id' => $id]);
                } else {
                    $stmt = $pdo->prepare(
                        'UPDATE admins SET role_id = :rid, username = :u, full_name = :fn, email = :em, status = :st
                         WHERE admin_id = :id'
                    );
                    $stmt->execute([':rid' => $roleId, ':u' => $username, ':fn' => $fullName, ':em' => $email, ':st' => $status, ':id' => $id]);
                }
                log_admin_action($pdo, (int)$current['admin_id'], 'UPDATE_ADMIN', 'admin', $id, "Updated admin account: {$username}.");
                json_success(['admin_id' => $id], 'Admin account updated.');
            } else {
                if (strlen($password) < 6) json_error('Password (at least 6 characters) is required for a new admin account.');
                $stmt = $pdo->prepare(
                    'INSERT INTO admins (role_id, username, full_name, email, password_hash, status)
                     VALUES (:rid, :u, :fn, :em, :ph, :st)'
                );
                $stmt->execute([
                    ':rid' => $roleId, ':u' => $username, ':fn' => $fullName, ':em' => $email,
                    ':ph' => password_hash($password, PASSWORD_BCRYPT), ':st' => $status,
                ]);
                $newId = (int)$pdo->lastInsertId();
                log_admin_action($pdo, (int)$current['admin_id'], 'CREATE_ADMIN', 'admin', $newId, "Created admin account: {$username}.");
                json_success(['admin_id' => $newId], 'Admin account created.', 201);
            }
            break;

        // ====================================================================
        // 11. REPORTS, ANALYTICS & CSV EXPORT
        // ====================================================================
        case 'reports':
            require_admin($pdo, 'can_view_reports');

            $monthlyRevenue = $pdo->query('SELECT * FROM vw_monthly_revenue ORDER BY revenue_month ASC')->fetchAll();
            $byPaymentMethod = $pdo->query(
                'SELECT payment_method,
                        COUNT(*) AS tx_count,
                        SUM(CASE WHEN payment_status = "Paid" THEN amount ELSE 0 END) AS paid_total,
                        SUM(CASE WHEN payment_status = "Pending" THEN amount ELSE 0 END) AS pending_total
                 FROM payments
                 GROUP BY payment_method
                 ORDER BY paid_total DESC'
            )->fetchAll();
            $byBudgetTier = $pdo->query(
                'SELECT budget_tier, COUNT(*) AS bookings_count,
                        ROUND(AVG(total_amount), 2) AS avg_booking_value,
                        SUM(total_amount) AS gross_value
                 FROM bookings
                 GROUP BY budget_tier
                 ORDER BY gross_value DESC'
            )->fetchAll();
            $byTravelerType = $pdo->query(
                'SELECT traveler_type, COUNT(*) AS bookings_count, SUM(travelers_count) AS total_travelers
                 FROM bookings
                 GROUP BY traveler_type
                 ORDER BY bookings_count DESC'
            )->fetchAll();
            $destinationPerformance = $pdo->query(
                'SELECT * FROM vw_destination_stats ORDER BY total_bookings DESC, avg_rating DESC'
            )->fetchAll();
            $nationalities = $pdo->query(
                'SELECT nationality, COUNT(*) AS customer_count
                 FROM customers
                 GROUP BY nationality
                 ORDER BY customer_count DESC
                 LIMIT 10'
            )->fetchAll();

            json_success([
                'monthly_revenue'         => $monthlyRevenue,
                'by_payment_method'       => $byPaymentMethod,
                'by_budget_tier'          => $byBudgetTier,
                'by_traveler_type'        => $byTravelerType,
                'destination_performance' => $destinationPerformance,
                'nationalities'           => $nationalities,
            ]);
            break;

        case 'export_csv':
            require_admin($pdo, 'can_view_reports');
            $type = clean_str($_GET['type'] ?? 'bookings', 30);

            $queries = [
                'bookings'     => 'SELECT booking_reference, customer_name, customer_email, traveler_type, group_size, trip_duration_days, budget_tier, departure_date, return_date, hotel_name, destinations_count, total_amount, booking_status, payment_status, created_at FROM vw_booking_summary ORDER BY created_at DESC',
                'payments'     => 'SELECT p.transaction_ref, b.booking_reference, c.full_name AS customer_name, p.payment_method, p.account_last4, p.amount, p.payment_status, p.paid_at, p.created_at FROM payments p INNER JOIN bookings b ON p.booking_id = b.booking_id INNER JOIN customers c ON b.customer_id = c.customer_id ORDER BY p.created_at DESC',
                'customers'    => 'SELECT customer_id, full_name, email, phone, gender, nationality, passport_number, account_status, created_at FROM customers ORDER BY created_at DESC',
                'destinations' => 'SELECT destination_id, name, category_name, municipality, entrance_fee, avg_rating, approved_reviews, total_bookings, status FROM vw_destination_stats ORDER BY total_bookings DESC',
            ];

            if (!isset($queries[$type])) {
                json_error('Invalid export type.');
            }

            $rows = $pdo->query($queries[$type])->fetchAll();
            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="ilocos_sur_' . $type . '_' . date('Ymd') . '.csv"');
            $out = fopen('php://output', 'w');
            if (!empty($rows)) {
                fputcsv($out, array_keys($rows[0]));
                foreach ($rows as $row) {
                    fputcsv($out, $row);
                }
            } else {
                fputcsv($out, ['No records found']);
            }
            fclose($out);
            exit;

        default:
            json_error('Unknown admin API action.', 400);
    }
} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ((int)$e->getCode() === 23000) {
        json_error('Duplicate entry or relational integrity constraint violation. Please check unique fields (name, email, username).', 409);
    }
    error_log('admin_api error: ' . $e->getMessage());
    json_error('A database error occurred while completing your request.', 500);
}
