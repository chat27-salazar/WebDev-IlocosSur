<?php
/**
 * Transactional Booking Handler (Normalized 3NF Persistence)
 * Atomically upserts Customer, creates Booking, links Booking Destinations (M:N),
 * inserts optional Booking Accommodation, and records masked Payment transaction.
 */
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../includes/helpers.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_error('Method Not Allowed', 405);
}

$input = read_json_body();
if (empty($input)) {
    json_error('Invalid or empty JSON payload.', 400);
}

// Allowed domain values matching SQL ENUM definitions
$validTravelerTypes = ['Solo', 'Couple', 'Family', 'Group'];
$validBudgets       = ['Budget', 'Mid-Range', 'Premium', 'Luxury'];
$validGenders       = ['Male', 'Female', 'Other'];
$validTripTypes     = ['One-way', 'Round-trip', 'Multi-city'];
$validFlightClasses = ['Economy', 'Business', 'First', 'Land Transport'];
$validSeats         = ['Not Available (N/A)', 'Window', 'Aisle', 'Middle'];
$validRooms         = ['Standard', 'Deluxe', 'Suite'];
$validMeals         = ['Not Available (N/A)', 'Standard', 'Vegetarian', 'Vegan', 'Halal'];
$validPayMethods    = ['Credit Card', 'Debit Card', 'GCash', 'Bank Transfer', 'Cash'];

// Sanitize & validate inputs
$travelerType = clean_str($input['planner_travelerType'] ?? 'Solo', 20);
if (!in_array($travelerType, $validTravelerTypes, true)) {
    $travelerType = 'Solo';
}
$groupSize = max(1, min(30, (int)($input['planner_groupSize'] ?? 1)));
$duration  = max(1, min(30, (int)($input['planner_duration'] ?? 3)));
$budgetTier = clean_str($input['planner_budget'] ?? 'Mid-Range', 20);
if (!in_array($budgetTier, $validBudgets, true)) {
    $budgetTier = 'Mid-Range';
}

// Accept BOTH array and JSON-encoded string for planner_destinations (fixes legacy bug)
$rawDestinations = $input['planner_destinations'] ?? [];
if (is_string($rawDestinations)) {
    $decodedDest = json_decode($rawDestinations, true);
    $rawDestinations = is_array($decodedDest) ? $decodedDest : [];
}
if (!is_array($rawDestinations)) {
    $rawDestinations = [];
}

// Personal details
$fullName       = clean_str($input['full_name'] ?? '', 150);
$dob            = clean_str($input['dob'] ?? '', 10);
$gender         = clean_str($input['gender'] ?? '', 20);
$nationality    = clean_str($input['nationality'] ?? '', 80);
$email          = strtolower(clean_str($input['email'] ?? '', 150));
$phone          = clean_str($input['phone'] ?? '', 30);
$passportNumber = strtoupper(clean_str($input['passport_number'] ?? '', 60));
$passportExpiry = clean_str($input['passport_expiry'] ?? '', 10);

// Travel details
$tripType       = clean_str($input['trip_type'] ?? '', 30);
$travelersCount = max(1, min(30, (int)($input['travelers_count'] ?? $groupSize)));
$origin         = clean_str($input['origin'] ?? '', 120);
$destination    = clean_str($input['destination'] ?? 'Ilocos Sur', 120);
$departureDate  = clean_str($input['departure_date'] ?? '', 10);
$returnDate     = clean_str($input['return_date'] ?? '', 10);
$flightClass    = clean_str($input['flight_class'] ?? 'Economy', 30);
$seatPreference = clean_str($input['seat_preference'] ?? 'Not Available (N/A)', 30);
$packageId      = !empty($input['package_id']) ? (int)$input['package_id'] : null;

// Accommodation details
$hotelIdRaw      = $input['hotel_id'] ?? null;
$hotelName       = clean_str($input['hotel_name'] ?? 'Not Available (N/A)', 150);
$roomType        = clean_str($input['room_type'] ?? 'Not Available (N/A)', 30);
$checkIn         = clean_str($input['check_in'] ?? '', 10);
$checkOut        = clean_str($input['check_out'] ?? '', 10);
$hotelGuests     = max(1, min(30, (int)($input['hotel_guests'] ?? $travelersCount)));
$mealPreference  = clean_str($input['meal_preference'] ?? 'Standard', 40);
$specialRequests = clean_str($input['special_requests'] ?? 'Not Available (N/A)', 255);

// Payment details
$travelInsurance = strtolower(clean_str($input['travel_insurance'] ?? 'no', 10)) === 'yes' ? 1 : 0;
$paymentMethod   = clean_str($input['payment_method'] ?? '', 30);
$cardNumberRaw   = clean_str($input['card_number'] ?? '', 100);
$billingAddress  = clean_str($input['billing_address'] ?? '', 255);

// Comprehensive validation
$errors = [];
if ($fullName === '') $errors[] = 'Full name is required.';
if (!is_valid_date($dob) || $dob >= date('Y-m-d')) $errors[] = 'A valid Date of Birth in the past is required.';
if (!in_array($gender, $validGenders, true)) $errors[] = 'Please select a valid gender.';
if ($nationality === '') $errors[] = 'Nationality is required.';
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) $errors[] = 'A valid email address is required.';
if ($phone === '') $errors[] = 'Phone number is required.';
if ($passportNumber === '') $errors[] = 'Passport or ID number is required.';
if (!is_valid_date($passportExpiry) || $passportExpiry < date('Y-m-d')) $errors[] = 'Passport/ID expiry date must be today or in the future.';

if (!in_array($tripType, $validTripTypes, true)) $errors[] = 'Please select a valid trip type.';
if ($origin === '') $errors[] = 'Origin city is required.';
if (!is_valid_date($departureDate)) $errors[] = 'A valid departure date is required.';
if ($tripType !== 'One-way') {
    if (!is_valid_date($returnDate) || $returnDate < $departureDate) {
        $errors[] = 'Return date must be on or after the departure date.';
    }
} else {
    $returnDate = is_valid_date($returnDate) ? $returnDate : null;
}
if (!in_array($flightClass, $validFlightClasses, true)) $flightClass = 'Economy';
if (!in_array($seatPreference, $validSeats, true)) $seatPreference = 'Not Available (N/A)';
if (!in_array($mealPreference, $validMeals, true)) $mealPreference = 'Standard';

$hasHotel = ($hotelName !== '' && $hotelName !== 'Not Available (N/A)');
if ($hasHotel) {
    if (!in_array($roomType, $validRooms, true)) {
        $roomType = 'Standard';
    }
    if (!is_valid_date($checkIn) || !is_valid_date($checkOut) || $checkOut <= $checkIn) {
        $errors[] = 'Hotel check-out date must be after the check-in date.';
    }
}

if (!in_array($paymentMethod, $validPayMethods, true)) $errors[] = 'Please select a valid payment method.';
if ($billingAddress === '') $errors[] = 'Billing address is required.';

if (!empty($errors)) {
    json_error(implode(' ', $errors), 422, ['errors' => $errors]);
}

try {
    $pdo->beginTransaction();

    // 1. Upsert Customer by unique email
    $custStmt = $pdo->prepare('SELECT customer_id, account_status FROM customers WHERE email = :email LIMIT 1');
    $custStmt->execute([':email' => $email]);
    $existingCustomer = $custStmt->fetch();

    if ($existingCustomer) {
        if ($existingCustomer['account_status'] === 'Suspended') {
            $pdo->rollBack();
            json_error('This customer account is currently suspended. Please contact the Tourism Office.', 403);
        }
        $customerId = (int)$existingCustomer['customer_id'];
        $updCust = $pdo->prepare(
            'UPDATE customers
             SET full_name = :full_name, dob = :dob, gender = :gender, nationality = :nationality,
                 phone = :phone, passport_number = :passport_number, passport_expiry = :passport_expiry
             WHERE customer_id = :id'
        );
        $updCust->execute([
            ':full_name'       => $fullName,
            ':dob'             => $dob,
            ':gender'          => $gender,
            ':nationality'     => $nationality,
            ':phone'           => $phone,
            ':passport_number' => $passportNumber,
            ':passport_expiry' => $passportExpiry,
            ':id'              => $customerId,
        ]);
    } else {
        $insCust = $pdo->prepare(
            'INSERT INTO customers (full_name, dob, gender, nationality, email, phone, passport_number, passport_expiry)
             VALUES (:full_name, :dob, :gender, :nationality, :email, :phone, :passport_number, :passport_expiry)'
        );
        $insCust->execute([
            ':full_name'       => $fullName,
            ':dob'             => $dob,
            ':gender'          => $gender,
            ':nationality'     => $nationality,
            ':email'           => $email,
            ':phone'           => $phone,
            ':passport_number' => $passportNumber,
            ':passport_expiry' => $passportExpiry,
        ]);
        $customerId = (int)$pdo->lastInsertId();
    }

    // 2. Resolve selected destinations & compute entrance fees
    $resolvedDestinations = [];
    $entranceFeesTotal = 0.0;

    if (!empty($rawDestinations)) {
        $findById   = $pdo->prepare('SELECT destination_id, name, entrance_fee FROM destinations WHERE destination_id = :id AND status = "Active" LIMIT 1');
        $findByName = $pdo->prepare('SELECT destination_id, name, entrance_fee FROM destinations WHERE name = :name AND status = "Active" LIMIT 1');

        foreach ($rawDestinations as $idx => $item) {
            $destRow = null;
            if (is_numeric($item)) {
                $findById->execute([':id' => (int)$item]);
                $destRow = $findById->fetch();
            } elseif (is_string($item) && trim($item) !== '') {
                $findByName->execute([':name' => trim($item)]);
                $destRow = $findByName->fetch();
            }
            if ($destRow && !isset($resolvedDestinations[(int)$destRow['destination_id']])) {
                $day = ($idx % $duration) + 1;
                $resolvedDestinations[(int)$destRow['destination_id']] = [
                    'destination_id' => (int)$destRow['destination_id'],
                    'planned_day'    => $day,
                    'entrance_fee'   => (float)$destRow['entrance_fee'],
                ];
                $entranceFeesTotal += ((float)$destRow['entrance_fee'] * $travelersCount);
            }
        }
    }

    // 3. Resolve hotel & compute accommodation cost
    $hotelId = null;
    $customHotelName = null;
    $accommodationCost = 0.0;
    $nights = 0;

    if ($hasHotel) {
        $dIn  = new DateTime($checkIn);
        $dOut = new DateTime($checkOut);
        $nights = max(1, (int)$dIn->diff($dOut)->days);

        $hotelRow = null;
        if (is_numeric($hotelIdRaw)) {
            $hStmt = $pdo->prepare('SELECT hotel_id, name, price_per_night FROM hotels WHERE hotel_id = :id AND status = "Active" LIMIT 1');
            $hStmt->execute([':id' => (int)$hotelIdRaw]);
            $hotelRow = $hStmt->fetch();
        }
        if (!$hotelRow && $hotelName !== 'Other') {
            $hStmt = $pdo->prepare('SELECT hotel_id, name, price_per_night FROM hotels WHERE name = :name AND status = "Active" LIMIT 1');
            $hStmt->execute([':name' => $hotelName]);
            $hotelRow = $hStmt->fetch();
        }

        $roomMultipliers = ['Standard' => 1.0, 'Deluxe' => 1.35, 'Suite' => 1.85];
        $multiplier = $roomMultipliers[$roomType] ?? 1.0;

        if ($hotelRow) {
            $hotelId = (int)$hotelRow['hotel_id'];
            $nightlyRate = (float)$hotelRow['price_per_night'] * $multiplier;
        } else {
            $customHotelName = $hotelName;
            $nightlyRate = 2500.00 * $multiplier;
        }
        $accommodationCost = round($nightlyRate * $nights, 2);
    }

    // 4. Compute Tour Guide/Logistics + Insurance + Total
    $tierDailyBase = [
        'Budget'    => 600.00,
        'Mid-Range' => 1100.00,
        'Premium'   => 1800.00,
        'Luxury'    => 3000.00,
    ];
    $tourServiceCost = round(($tierDailyBase[$budgetTier] ?? 1100.00) * $duration * max(1, ceil($travelersCount / 2)), 2);
    $insuranceCost   = $travelInsurance ? round(350.00 * $travelersCount, 2) : 0.00;
    $totalAmount     = round($tourServiceCost + $entranceFeesTotal + $accommodationCost + $insuranceCost, 2);

    // 5. Insert Booking Header
    $bookingReference = generate_booking_reference($pdo);
    $insBooking = $pdo->prepare(
        'INSERT INTO bookings (
            booking_reference, customer_id, package_id, traveler_type, group_size,
            trip_duration_days, budget_tier, trip_type, travelers_count,
            origin_city, destination_city, departure_date, return_date,
            flight_class, seat_preference, travel_insurance, total_amount, booking_status
        ) VALUES (
            :booking_reference, :customer_id, :package_id, :traveler_type, :group_size,
            :trip_duration_days, :budget_tier, :trip_type, :travelers_count,
            :origin_city, :destination_city, :departure_date, :return_date,
            :flight_class, :seat_preference, :travel_insurance, :total_amount, "Pending"
        )'
    );
    $insBooking->execute([
        ':booking_reference'  => $bookingReference,
        ':customer_id'        => $customerId,
        ':package_id'         => $packageId,
        ':traveler_type'      => $travelerType,
        ':group_size'         => $groupSize,
        ':trip_duration_days' => $duration,
        ':budget_tier'        => $budgetTier,
        ':trip_type'          => $tripType,
        ':travelers_count'    => $travelersCount,
        ':origin_city'        => $origin,
        ':destination_city'   => $destination,
        ':departure_date'     => $departureDate,
        ':return_date'        => $returnDate,
        ':flight_class'       => $flightClass,
        ':seat_preference'    => $seatPreference,
        ':travel_insurance'   => $travelInsurance,
        ':total_amount'       => $totalAmount,
    ]);
    $bookingId = (int)$pdo->lastInsertId();

    // 6. Insert Booking Destinations (M:N)
    if (!empty($resolvedDestinations)) {
        $insBD = $pdo->prepare(
            'INSERT INTO booking_destinations (booking_id, destination_id, planned_day)
             VALUES (:booking_id, :destination_id, :planned_day)'
        );
        foreach ($resolvedDestinations as $destItem) {
            $insBD->execute([
                ':booking_id'     => $bookingId,
                ':destination_id' => $destItem['destination_id'],
                ':planned_day'    => $destItem['planned_day'],
            ]);
        }
    }

    // 7. Insert Booking Accommodation (if hotel selected)
    if ($hasHotel) {
        $insAcc = $pdo->prepare(
            'INSERT INTO booking_accommodations (
                booking_id, hotel_id, custom_hotel_name, room_type,
                check_in_date, check_out_date, guests_count,
                meal_preference, special_requests, accommodation_cost
            ) VALUES (
                :booking_id, :hotel_id, :custom_hotel_name, :room_type,
                :check_in_date, :check_out_date, :guests_count,
                :meal_preference, :special_requests, :accommodation_cost
            )'
        );
        $insAcc->execute([
            ':booking_id'         => $bookingId,
            ':hotel_id'           => $hotelId,
            ':custom_hotel_name'  => $customHotelName,
            ':room_type'          => $roomType,
            ':check_in_date'      => $checkIn,
            ':check_out_date'     => $checkOut,
            ':guests_count'       => $hotelGuests,
            ':meal_preference'    => $mealPreference,
            ':special_requests'   => $specialRequests,
            ':accommodation_cost' => $accommodationCost,
        ]);
    }

    // 8. Insert Payment Record (Masked Last 4 Digits Only)
    $transactionRef = generate_transaction_ref();
    $last4 = extract_last4($cardNumberRaw);
    $insPay = $pdo->prepare(
        'INSERT INTO payments (
            booking_id, transaction_ref, payment_method, account_last4,
            billing_address, amount, payment_status
        ) VALUES (
            :booking_id, :transaction_ref, :payment_method, :account_last4,
            :billing_address, :amount, "Pending"
        )'
    );
    $insPay->execute([
        ':booking_id'      => $bookingId,
        ':transaction_ref' => $transactionRef,
        ':payment_method'  => $paymentMethod,
        ':account_last4'   => $last4,
        ':billing_address' => $billingAddress,
        ':amount'          => $totalAmount,
    ]);

    $pdo->commit();

    json_success([
        'booking_id'        => $bookingId,
        'booking_reference' => $bookingReference,
        'transaction_ref'   => $transactionRef,
        'total_amount'      => $totalAmount,
        'breakdown'         => [
            'tour_service'   => $tourServiceCost,
            'entrance_fees'  => $entranceFeesTotal,
            'accommodation'  => $accommodationCost,
            'insurance'      => $insuranceCost,
            'nights'         => $nights,
        ],
    ], 'Booking complete! Keep your booking reference to track your reservation.', 201);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Booking transaction failed: ' . $e->getMessage());
    json_error('Unable to complete booking due to a server error. Please try again.', 500);
}
