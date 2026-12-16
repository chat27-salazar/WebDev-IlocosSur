CREATE DATABASE IF NOT EXISTS ilocos_sur_db
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE ilocos_sur_db;

SET FOREIGN_KEY_CHECKS = 0;

DROP VIEW IF EXISTS vw_booking_summary;
DROP VIEW IF EXISTS vw_destination_stats;
DROP VIEW IF EXISTS vw_monthly_revenue;

DROP TABLE IF EXISTS admin_activity_logs;
DROP TABLE IF EXISTS announcements;
DROP TABLE IF EXISTS reviews;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS booking_accommodations;
DROP TABLE IF EXISTS booking_destinations;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS tour_package_stops;
DROP TABLE IF EXISTS tour_packages;
DROP TABLE IF EXISTS destination_hotels;
DROP TABLE IF EXISTS hotels;
DROP TABLE IF EXISTS destinations;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS admins;
DROP TABLE IF EXISTS admin_roles;

SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE admin_roles (
    role_id             INT AUTO_INCREMENT PRIMARY KEY,
    role_name           VARCHAR(50) NOT NULL UNIQUE,
    description         VARCHAR(255) NOT NULL,
    can_manage_admins   TINYINT(1) NOT NULL DEFAULT 0,
    can_manage_tours    TINYINT(1) NOT NULL DEFAULT 1,
    can_manage_bookings TINYINT(1) NOT NULL DEFAULT 1,
    can_manage_reviews  TINYINT(1) NOT NULL DEFAULT 1,
    can_view_reports    TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE admins (
    admin_id       INT AUTO_INCREMENT PRIMARY KEY,
    role_id        INT NOT NULL,
    username       VARCHAR(50) NOT NULL UNIQUE,
    full_name      VARCHAR(120) NOT NULL,
    email          VARCHAR(150) NOT NULL UNIQUE,
    password_hash  VARCHAR(255) NOT NULL,
    status         ENUM('Active', 'Inactive', 'Suspended') NOT NULL DEFAULT 'Active',
    last_login_at  DATETIME NULL,
    created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_admins_role
        FOREIGN KEY (role_id) REFERENCES admin_roles(role_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE categories (
    category_id  INT AUTO_INCREMENT PRIMARY KEY,
    slug         VARCHAR(40) NOT NULL UNIQUE,
    name         VARCHAR(60) NOT NULL UNIQUE,
    badge_label  VARCHAR(40) NOT NULL,
    color_hex    CHAR(7) NOT NULL DEFAULT '#2C5EAD'
) ENGINE=InnoDB;

CREATE TABLE destinations (
    destination_id         INT AUTO_INCREMENT PRIMARY KEY,
    category_id            INT NOT NULL,
    name                   VARCHAR(120) NOT NULL UNIQUE,
    short_description      VARCHAR(255) NOT NULL,
    historical_background  TEXT NOT NULL,
    cultural_significance  TEXT NOT NULL,
    visitor_highlights     TEXT NOT NULL,
    image_url              VARCHAR(255) NOT NULL,
    municipality           VARCHAR(80) NOT NULL DEFAULT 'Vigan City',
    distance_km            DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    distance_label         VARCHAR(120) NOT NULL,
    opening_hours          VARCHAR(80) NOT NULL,
    entrance_fee           DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    best_time_to_visit     VARCHAR(120) NOT NULL,
    estimated_duration     VARCHAR(50) NOT NULL DEFAULT '1-2 hours',
    parking_info           VARCHAR(120) NOT NULL DEFAULT 'Available nearby',
    safety_note            VARCHAR(255) NOT NULL,
    map_x_percent          DECIMAL(5,2) NOT NULL DEFAULT 43.00,
    map_y_percent          DECIMAL(5,2) NOT NULL DEFAULT 30.00,
    is_featured            TINYINT(1) NOT NULL DEFAULT 1,
    status                 ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
    created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_destinations_category
        FOREIGN KEY (category_id) REFERENCES categories(category_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_dest_distance CHECK (distance_km >= 0),
    CONSTRAINT chk_dest_fee CHECK (entrance_fee >= 0),
    CONSTRAINT chk_dest_map_x CHECK (map_x_percent BETWEEN 0 AND 100),
    CONSTRAINT chk_dest_map_y CHECK (map_y_percent BETWEEN 0 AND 100),
    INDEX idx_destinations_category_status (category_id, status)
) ENGINE=InnoDB;

CREATE TABLE hotels (
    hotel_id         INT AUTO_INCREMENT PRIMARY KEY,
    name             VARCHAR(150) NOT NULL UNIQUE,
    municipality     VARCHAR(80) NOT NULL DEFAULT 'Vigan City',
    address          VARCHAR(255) NOT NULL,
    rating           DECIMAL(3,1) NOT NULL DEFAULT 8.5,
    review_count     INT UNSIGNED NOT NULL DEFAULT 0,
    price_per_night  DECIMAL(10,2) NOT NULL,
    tier             ENUM('Budget', 'Mid-Range', 'Premium', 'Luxury') NOT NULL DEFAULT 'Mid-Range',
    contact_phone    VARCHAR(30) NULL,
    booking_url      VARCHAR(500) NULL,
    status           ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
    created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_hotel_rating CHECK (rating BETWEEN 0.0 AND 10.0),
    CONSTRAINT chk_hotel_price CHECK (price_per_night >= 0)
) ENGINE=InnoDB;

CREATE TABLE destination_hotels (
    destination_id  INT NOT NULL,
    hotel_id        INT NOT NULL,
    distance_km     DECIMAL(5,2) NOT NULL DEFAULT 1.00,
    PRIMARY KEY (destination_id, hotel_id),
    CONSTRAINT fk_dh_destination
        FOREIGN KEY (destination_id) REFERENCES destinations(destination_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_dh_hotel
        FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT chk_dh_distance CHECK (distance_km >= 0)
) ENGINE=InnoDB;

CREATE TABLE tour_packages (
    package_id      INT AUTO_INCREMENT PRIMARY KEY,
    title           VARCHAR(150) NOT NULL UNIQUE,
    subtitle        VARCHAR(255) NOT NULL,
    duration_days   TINYINT UNSIGNED NOT NULL DEFAULT 1,
    base_price      DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    budget_tier     ENUM('Budget', 'Mid-Range', 'Premium', 'Luxury') NOT NULL DEFAULT 'Mid-Range',
    transport_mode  ENUM('Tricycle', 'Kalesa', 'Van', 'Mixed') NOT NULL DEFAULT 'Tricycle',
    is_featured     TINYINT(1) NOT NULL DEFAULT 0,
    status          ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
    created_by      INT NULL,
    created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_packages_admin
        FOREIGN KEY (created_by) REFERENCES admins(admin_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_package_days CHECK (duration_days BETWEEN 1 AND 14),
    CONSTRAINT chk_package_price CHECK (base_price >= 0)
) ENGINE=InnoDB;

CREATE TABLE tour_package_stops (
    stop_id               INT AUTO_INCREMENT PRIMARY KEY,
    package_id            INT NOT NULL,
    destination_id        INT NOT NULL,
    day_number            TINYINT UNSIGNED NOT NULL DEFAULT 1,
    stop_order            TINYINT UNSIGNED NOT NULL,
    scheduled_time        VARCHAR(20) NOT NULL,
    activity_title        VARCHAR(150) NOT NULL,
    activity_description  VARCHAR(255) NOT NULL,
    tip                   VARCHAR(255) NULL,
    UNIQUE KEY uq_package_day_order (package_id, day_number, stop_order),
    CONSTRAINT fk_stops_package
        FOREIGN KEY (package_id) REFERENCES tour_packages(package_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_stops_destination
        FOREIGN KEY (destination_id) REFERENCES destinations(destination_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE customers (
    customer_id      INT AUTO_INCREMENT PRIMARY KEY,
    full_name        VARCHAR(150) NOT NULL,
    dob              DATE NOT NULL,
    gender           ENUM('Male', 'Female', 'Other') NOT NULL,
    nationality      VARCHAR(80) NOT NULL,
    email            VARCHAR(150) NOT NULL UNIQUE,
    phone            VARCHAR(30) NOT NULL,
    passport_number  VARCHAR(60) NOT NULL,
    passport_expiry  DATE NOT NULL,
    account_status   ENUM('Active', 'Suspended', 'Archived') NOT NULL DEFAULT 'Active',
    created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_customers_status (account_status),
    INDEX idx_customers_name (full_name)
) ENGINE=InnoDB;

CREATE TABLE bookings (
    booking_id           INT AUTO_INCREMENT PRIMARY KEY,
    booking_reference    VARCHAR(20) NOT NULL UNIQUE,
    customer_id          INT NOT NULL,
    package_id           INT NULL,
    traveler_type        ENUM('Solo', 'Couple', 'Family', 'Group') NOT NULL DEFAULT 'Solo',
    group_size           TINYINT UNSIGNED NOT NULL DEFAULT 1,
    trip_duration_days   TINYINT UNSIGNED NOT NULL DEFAULT 3,
    budget_tier          ENUM('Budget', 'Mid-Range', 'Premium', 'Luxury') NOT NULL DEFAULT 'Mid-Range',
    trip_type            ENUM('One-way', 'Round-trip', 'Multi-city') NOT NULL,
    travelers_count      TINYINT UNSIGNED NOT NULL DEFAULT 1,
    origin_city          VARCHAR(120) NOT NULL,
    destination_city     VARCHAR(120) NOT NULL DEFAULT 'Ilocos Sur',
    departure_date       DATE NOT NULL,
    return_date          DATE NULL,
    flight_class         ENUM('Economy', 'Business', 'First', 'Land Transport') NOT NULL DEFAULT 'Economy',
    seat_preference      ENUM('Not Available (N/A)', 'Window', 'Aisle', 'Middle') NOT NULL DEFAULT 'Not Available (N/A)',
    travel_insurance     TINYINT(1) NOT NULL DEFAULT 0,
    total_amount         DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    booking_status       ENUM('Pending', 'Confirmed', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Pending',
    managed_by_admin_id  INT NULL,
    admin_notes          TEXT NULL,
    created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_bookings_customer
        FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_bookings_package
        FOREIGN KEY (package_id) REFERENCES tour_packages(package_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_bookings_admin
        FOREIGN KEY (managed_by_admin_id) REFERENCES admins(admin_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_bookings_group_size CHECK (group_size >= 1),
    CONSTRAINT chk_bookings_travelers CHECK (travelers_count >= 1),
    CONSTRAINT chk_bookings_duration CHECK (trip_duration_days BETWEEN 1 AND 30),
    CONSTRAINT chk_bookings_total CHECK (total_amount >= 0),
    INDEX idx_bookings_status (booking_status),
    INDEX idx_bookings_departure (departure_date),
    INDEX idx_bookings_created (created_at)
) ENGINE=InnoDB;

CREATE TABLE booking_destinations (
    booking_id      INT NOT NULL,
    destination_id  INT NOT NULL,
    planned_day     TINYINT UNSIGNED NOT NULL DEFAULT 1,
    PRIMARY KEY (booking_id, destination_id),
    CONSTRAINT fk_bd_booking
        FOREIGN KEY (booking_id) REFERENCES bookings(booking_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_bd_destination
        FOREIGN KEY (destination_id) REFERENCES destinations(destination_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE booking_accommodations (
    accommodation_id    INT AUTO_INCREMENT PRIMARY KEY,
    booking_id          INT NOT NULL UNIQUE,
    hotel_id            INT NULL,
    custom_hotel_name   VARCHAR(150) NULL,
    room_type           ENUM('Standard', 'Deluxe', 'Suite') NOT NULL DEFAULT 'Standard',
    check_in_date       DATE NOT NULL,
    check_out_date      DATE NOT NULL,
    guests_count        TINYINT UNSIGNED NOT NULL DEFAULT 1,
    meal_preference     ENUM('Not Available (N/A)', 'Standard', 'Vegetarian', 'Vegan', 'Halal') NOT NULL DEFAULT 'Standard',
    special_requests    VARCHAR(255) NOT NULL DEFAULT 'Not Available (N/A)',
    accommodation_cost  DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    CONSTRAINT fk_ba_booking
        FOREIGN KEY (booking_id) REFERENCES bookings(booking_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_ba_hotel
        FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_ba_guests CHECK (guests_count >= 1),
    CONSTRAINT chk_ba_dates CHECK (check_out_date >= check_in_date),
    CONSTRAINT chk_ba_cost CHECK (accommodation_cost >= 0)
) ENGINE=InnoDB;

CREATE TABLE payments (
    payment_id           INT AUTO_INCREMENT PRIMARY KEY,
    booking_id           INT NOT NULL,
    transaction_ref      VARCHAR(40) NOT NULL UNIQUE,
    payment_method       ENUM('Credit Card', 'Debit Card', 'GCash', 'Bank Transfer', 'Cash') NOT NULL,
    account_last4        CHAR(4) NULL,
    billing_address      VARCHAR(255) NOT NULL,
    amount               DECIMAL(10,2) NOT NULL,
    payment_status       ENUM('Pending', 'Paid', 'Failed', 'Refunded') NOT NULL DEFAULT 'Pending',
    paid_at              DATETIME NULL,
    verified_by_admin_id INT NULL,
    created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_payments_booking
        FOREIGN KEY (booking_id) REFERENCES bookings(booking_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_payments_admin
        FOREIGN KEY (verified_by_admin_id) REFERENCES admins(admin_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_payment_amount CHECK (amount >= 0),
    INDEX idx_payments_status (payment_status),
    INDEX idx_payments_booking (booking_id)
) ENGINE=InnoDB;

CREATE TABLE reviews (
    review_id             INT AUTO_INCREMENT PRIMARY KEY,
    destination_id        INT NOT NULL,
    customer_id           INT NULL,
    reviewer_name         VARCHAR(120) NOT NULL,
    reviewer_email        VARCHAR(150) NOT NULL,
    rating                TINYINT UNSIGNED NOT NULL,
    comment               TEXT NOT NULL,
    status                ENUM('Pending', 'Approved', 'Hidden') NOT NULL DEFAULT 'Pending',
    moderated_by_admin_id INT NULL,
    created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_reviews_destination
        FOREIGN KEY (destination_id) REFERENCES destinations(destination_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_reviews_customer
        FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_reviews_admin
        FOREIGN KEY (moderated_by_admin_id) REFERENCES admins(admin_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_review_rating CHECK (rating BETWEEN 1 AND 5),
    INDEX idx_reviews_dest_status (destination_id, status)
) ENGINE=InnoDB;

CREATE TABLE announcements (
    announcement_id      INT AUTO_INCREMENT PRIMARY KEY,
    title                VARCHAR(150) NOT NULL,
    message              TEXT NOT NULL,
    type                 ENUM('Info', 'Advisory', 'Promo', 'Event') NOT NULL DEFAULT 'Info',
    start_date           DATE NULL,
    end_date             DATE NULL,
    is_active            TINYINT(1) NOT NULL DEFAULT 1,
    created_by_admin_id  INT NULL,
    created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_announcements_admin
        FOREIGN KEY (created_by_admin_id) REFERENCES admins(admin_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    INDEX idx_announcements_active (is_active, start_date, end_date)
) ENGINE=InnoDB;

CREATE TABLE admin_activity_logs (
    log_id       INT AUTO_INCREMENT PRIMARY KEY,
    admin_id     INT NULL,
    action       VARCHAR(80) NOT NULL,
    entity_type  VARCHAR(50) NOT NULL,
    entity_id    INT NULL,
    details      VARCHAR(255) NOT NULL,
    created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_logs_admin
        FOREIGN KEY (admin_id) REFERENCES admins(admin_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    INDEX idx_logs_created (created_at)
) ENGINE=InnoDB;

CREATE VIEW vw_destination_stats AS
SELECT
    d.destination_id,
    d.name,
    c.slug AS category_slug,
    c.name AS category_name,
    c.badge_label,
    c.color_hex,
    d.municipality,
    d.entrance_fee,
    d.status,
    ROUND(COALESCE(AVG(CASE WHEN r.status = 'Approved' THEN r.rating END), 4.7), 1) AS avg_rating,
    COUNT(DISTINCT CASE WHEN r.status = 'Approved' THEN r.review_id END) AS approved_reviews,
    COUNT(DISTINCT bd.booking_id) AS total_bookings
FROM destinations d
INNER JOIN categories c ON d.category_id = c.category_id
LEFT JOIN reviews r ON d.destination_id = r.destination_id
LEFT JOIN booking_destinations bd ON d.destination_id = bd.destination_id
GROUP BY d.destination_id, d.name, c.slug, c.name, c.badge_label, c.color_hex, d.municipality, d.entrance_fee, d.status;

CREATE VIEW vw_booking_summary AS
SELECT
    b.booking_id,
    b.booking_reference,
    c.customer_id,
    c.full_name AS customer_name,
    c.email AS customer_email,
    c.phone AS customer_phone,
    b.traveler_type,
    b.group_size,
    b.trip_duration_days,
    b.budget_tier,
    b.departure_date,
    b.return_date,
    b.total_amount,
    b.booking_status,
    COALESCE(p.payment_status, 'Pending') AS payment_status,
    p.payment_method,
    p.transaction_ref,
    COALESCE(h.name, ba.custom_hotel_name, 'No Hotel Selected') AS hotel_name,
    COUNT(DISTINCT bd.destination_id) AS destinations_count,
    b.created_at
FROM bookings b
INNER JOIN customers c ON b.customer_id = c.customer_id
LEFT JOIN payments p ON p.payment_id = (
    SELECT MAX(p2.payment_id) FROM payments p2 WHERE p2.booking_id = b.booking_id
)
LEFT JOIN booking_accommodations ba ON ba.booking_id = b.booking_id
LEFT JOIN hotels h ON h.hotel_id = ba.hotel_id
LEFT JOIN booking_destinations bd ON bd.booking_id = b.booking_id
GROUP BY
    b.booking_id, b.booking_reference, c.customer_id, c.full_name, c.email, c.phone,
    b.traveler_type, b.group_size, b.trip_duration_days, b.budget_tier,
    b.departure_date, b.return_date, b.total_amount, b.booking_status,
    p.payment_status, p.payment_method, p.transaction_ref, h.name, ba.custom_hotel_name, b.created_at;

CREATE VIEW vw_monthly_revenue AS
SELECT
    DATE_FORMAT(p.created_at, '%Y-%m') AS revenue_month,
    COUNT(DISTINCT p.booking_id) AS total_bookings,
    SUM(CASE WHEN p.payment_status = 'Paid' THEN p.amount ELSE 0 END) AS paid_revenue,
    SUM(CASE WHEN p.payment_status = 'Pending' THEN p.amount ELSE 0 END) AS pending_revenue,
    SUM(CASE WHEN p.payment_status = 'Refunded' THEN p.amount ELSE 0 END) AS refunded_amount
FROM payments p
GROUP BY DATE_FORMAT(p.created_at, '%Y-%m');

INSERT INTO admin_roles (role_id, role_name, description, can_manage_admins, can_manage_tours, can_manage_bookings, can_manage_reviews, can_view_reports) VALUES
(1, 'Super Admin',       'Full unrestricted access to all system modules and administrator accounts.', 1, 1, 1, 1, 1),
(2, 'Tour Manager',      'Manages destinations, categories, partner hotels, tour packages, and announcements.', 0, 1, 0, 1, 1),
(3, 'Booking Officer',   'Manages customer accounts, trip reservations, payment verification, and reports.', 0, 0, 1, 0, 1),
(4, 'Content Moderator', 'Moderates visitor reviews, ratings, and portal announcements.', 0, 0, 0, 1, 0);

INSERT INTO admins (admin_id, role_id, username, full_name, email, password_hash, status) VALUES
(1, 1, 'admin',          'Maria Clara Crisologo', 'admin@ilocossur.gov.ph',    '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'Active'),
(2, 2, 'tourmanager',    'Rafael Salcedo',        'tours@ilocossur.gov.ph',    '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'Active'),
(3, 3, 'bookingofficer', 'Elena Quirino',         'bookings@ilocossur.gov.ph', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'Active');

INSERT INTO categories (category_id, slug, name, badge_label, color_hex) VALUES
(1, 'heritage', 'Heritage Sites',    'Heritage', '#2C5EAD'),
(2, 'church',   'Churches',          'Church',   '#7B1FA2'),
(3, 'beach',    'Beaches',           'Beach',    '#00ACC1'),
(4, 'nature',   'Nature',            'Nature',   '#43A047'),
(5, 'family',   'Family Activities', 'Family',   '#FF9800');

INSERT INTO destinations (
    destination_id, category_id, name, short_description, historical_background,
    cultural_significance, visitor_highlights, image_url, municipality,
    distance_km, distance_label, opening_hours, entrance_fee,
    best_time_to_visit, estimated_duration, parking_info, safety_note,
    map_x_percent, map_y_percent, is_featured, status
) VALUES
(1, 1, 'Vigan Heritage Village',
 'UNESCO World Heritage colonial town with cobblestone streets.',
 'Founded in 1572 by Juan de Salcedo, Vigan was the third-largest Spanish colonial city in the Philippines. Its streets have remained virtually unchanged for over 450 years, earning it UNESCO World Heritage status in 1999.',
 'Vigan represents the best-preserved planned Spanish colonial town in Asia, fusing Ilocano craftsmanship, Chinese trade heritage, and European urban architecture into a living museum.',
 'Step back in time on historic cobblestone streets, ride a traditional kalesa at sunset, and taste authentic Vigan empanada, okoy, and longganisa.',
 '../images/vigan-heritage-village.png', 'Vigan City', 0.00, '0 km from Vigan · town center',
 '6:00 AM - 6:00 PM', 0.00, 'Early morning (6-9 AM) or late afternoon (4-7 PM)', '3-4 hours',
 'Public parking available near Plaza Salcedo', 'Watch for horse-drawn kalesa carriages on narrow lanes and stay hydrated.',
 43.00, 30.00, 1, 'Active'),

(2, 1, 'Calle Crisologo',
 'Iconic cobblestone street with colonial Spanish architecture.',
 'Formerly the bustling commercial hub of old Ciudad Fernandina, Calle Crisologo housed wealthy mestizo merchant families who traded woven abel cloth, indigo, and gold.',
 'Its intact bahay-na-bato ancestral mansions with capiz shell windows showcase centuries-old Ilocano-Spanish masonry and heritage preservation.',
 'Stroll under glowing heritage streetlamps at dusk, browse local pottery and Abel Iloko weaving shops, and capture timeless photographs.',
 '../images/calle-crisologo.png', 'Vigan City', 0.30, '0.3 km from Vigan · ~5 min walk',
 'Open 24 hours', 0.00, 'Sunrise (6 AM) or illuminated evening (6-9 PM)', '1-2 hours',
 'Pedestrian-only zone; park at Plaza Burgos', 'Wear comfortable walking shoes for uneven cobblestones.',
 43.50, 31.00, 1, 'Active'),

(3, 2, 'Bantay Bell Tower',
 '16th-century watchtower with panoramic city views.',
 'Constructed in 1591 beside St. Augustine Parish Church, the brick belfry served as a coastal watchtower alerting residents of approaching pirates during the Spanish colonial era.',
 'A proud symbol of Ilocano resilience and faith, the tower stands atop a green hill overlooking Vigan and the Abra River delta.',
 'Climb the historic brick staircase to the belfry deck for 360-degree sunrise views and ring the heritage bell.',
 '../images/bantay-church.jpg', 'Bantay', 1.50, '1.5 km from Vigan · ~10 min by tricycle',
 '6:00 AM - 6:00 PM', 20.00, 'Morning (7-10 AM) or golden hour (4-5:30 PM)', '1 hour',
 'Dedicated church courtyard parking available', 'Hold railings when climbing the narrow interior stairs.',
 45.00, 29.00, 1, 'Active'),

(4, 5, 'Baluarte Zoo',
 'Private zoo with exotic animals and lush botanical gardens.',
 'Established as an interactive wildlife sanctuary in Brgy. Salindeg, Baluarte covers rolling hills designed to give visitors close-up educational encounters with diverse species.',
 'Serves as Ilocos Sur''s premier family eco-park and conservation showcase, pairing wildlife education with scenic hilltop vistas.',
 'Enjoy free-roaming deer and peacocks, live animal shows, safari gallery exhibits, and panoramic view decks ideal for kids and groups.',
 '../images/baluarte-zoo.jpg', 'Vigan City', 3.00, '3 km from Vigan · ~15 min by tricycle',
 '8:00 AM - 5:00 PM', 0.00, 'Morning (8-11 AM) when animals are most active', '2-3 hours',
 'Large free parking area at main entrance', 'Follow zookeeper guidelines and do not feed animals without supervision.',
 44.00, 33.00, 1, 'Active'),

(5, 4, 'Hidden Garden',
 'Lush tropical garden paradise with waterfalls and rare plants.',
 'Started as a private landscaped nursery in Barangay Bulala, Hidden Garden blossomed into one of Vigan''s most beloved culinary and botanical retreats.',
 'Celebrates Ilocano farm-to-table gastronomy alongside traditional clay pottery crafts sourced from nearby Pagburnayan.',
 'Dine al fresco amidst koi ponds and lush ferns while savoring crispy bagnet, poqui-poqui, pinakbet, and halo-halo.',
 '../images/hidden-garden-vigan.jpg', 'Vigan City', 4.00, '4 km from Vigan · ~20 min by tricycle',
 '8:00 AM - 9:00 PM', 50.00, 'Lunch (11:30 AM-2 PM) or breezy dinner (6-8 PM)', '1.5-2 hours',
 'On-site garden parking available', 'Paths can be damp near waterfalls; wear non-slip footwear.',
 42.00, 32.00, 1, 'Active'),

(6, 3, 'Santiago Cove',
 'Secluded cove with turquoise waters and dramatic cliffs.',
 'Known locally as the Boracay of Ilocos Sur, Barangay Sabangan''s crescent-shaped bay has long sheltered local fishermen and coastal travelers.',
 'Highlights Ilocos Sur''s vibrant maritime culture and sustainable community-run beach tourism.',
 'Swim in calm turquoise waters, kayak along rocky headlands, enjoy freshly grilled seafood, and watch breathtaking West Philippine Sea sunsets.',
 '../images/santiago-cove.jpg', 'Santiago', 22.00, '22 km from Vigan · ~45 min by tricycle',
 '6:00 AM - 6:00 PM', 30.00, 'Mid-morning to sunset (9 AM-5:30 PM)', '3-4 hours',
 'Resort and public beachfront parking available', 'Apply reef-safe sunscreen and heed local lifeguard flags.',
 44.00, 62.00, 1, 'Active'),

(7, 4, 'Pinsal Falls',
 'Multi-tiered waterfall surrounded by lush mountain forest.',
 'Carved into the foothills of Santa Maria, Pinsal Falls is the largest waterfall in the Ilocos Region and inspired centuries of local folklore about the giant Angalo.',
 'A treasured natural landmark symbolizing Ilocano legends and highland biodiversity.',
 'Take a refreshing dip in cool natural emerald pools, hike up to the upper cascades, and soak in tranquil mountain scenery.',
 '../images/pinsal-falls.jpg', 'Santa Maria', 18.00, '18 km from Vigan · ~35 min by tricycle',
 '7:00 AM - 5:00 PM', 25.00, 'Dry season mornings (8-11 AM)', '2-3 hours',
 'Designated eco-tourism parking near trailhead', 'Rocks near the falls are slippery; water shoes are recommended.',
 49.00, 49.00, 1, 'Active'),

(8, 2, 'Sta. Maria Church',
 'UNESCO baroque church atop a hill with sweeping valley views.',
 'Built in 1765, the Church of Our Lady of the Assumption sits strategically atop an elevated citadel hill and was inscribed as a UNESCO World Heritage Site in 1993.',
 'One of only four Baroque Churches of the Philippines recognized by UNESCO, renowned for its massive brick buttresses and fortress-like silhouette.',
 'Ascend the monumental 85-step granite stairway, admire the monumental red-brick facade, and take in sweeping views of Santa Maria.',
 '../images/sta-maria-church.jpg', 'Santa Maria', 27.00, '27 km from Vigan · ~55 min by car',
 '6:00 AM - 6:00 PM', 0.00, 'Early morning (7-9 AM) or late afternoon (4-5:30 PM)', '1-1.5 hours',
 'Parking available at the base and upper side road', 'Observe modest attire and silence inside the active parish.',
 46.00, 50.00, 1, 'Active'),

(9, 3, 'Sta Catalina Beach',
 'Volcanic sand beach famous for stunning sunsets and surfing.',
 'Located minutes west of Vigan, Sta. Catalina''s dark volcanic shoreline has been a favorite weekend escape for Ilocano families for generations.',
 'Blends laid-back coastal living with local fishing traditions right next to the historic capital.',
 'Catch beginner-friendly swells, enjoy peaceful shoreline walks on mineral-rich sand, and witness fiery golden sunsets.',
 '../images/sta-catalina-beach.png', 'Santa Catalina', 30.00, '30 km from Vigan · ~60 min by car',
 'Open 24 hours', 0.00, 'Late afternoon (3:30-6 PM) for sunset', '2-3 hours',
 'Roadside coastal parking near cottages', 'Strong afternoon currents can occur; swim in designated areas.',
 40.00, 30.00, 1, 'Active');

INSERT INTO hotels (hotel_id, name, municipality, address, rating, review_count, price_per_night, tier, contact_phone, booking_url, status) VALUES
(1, 'Airport View Hotel Vigan', 'Vigan City', 'Mindoro Road, Vigan City, Ilocos Sur',       9.4,   9,  2295.00, 'Budget',    '+63 (077) 722-1101', 'https://www.trivago.com.ph/', 'Active'),
(2, 'Vigan Plaza Hotel',        'Vigan City', 'Plaza Burgos, Vigan City, Ilocos Sur',       9.2,  18,  3600.00, 'Mid-Range', '+63 (077) 722-1527', 'https://www.trivago.com.ph/', 'Active'),
(3, 'NSCC Casa De Vigan',       'Vigan City', 'Jose Singson St., Vigan City, Ilocos Sur',   8.3, 114,  1624.00, 'Budget',    '+63 (077) 722-3044', 'https://www.trivago.com.ph/', 'Active'),
(4, 'Hotel Mercante',           'Vigan City', 'Mena Crisologo St., Vigan City, Ilocos Sur', 8.3, 189,  7000.00, 'Premium',   '+63 (077) 604-0288', 'https://www.trivago.com.ph/', 'Active'),
(5, 'Vigan Traversa Hotel',     'Vigan City', 'Quezon Avenue, Vigan City, Ilocos Sur',      8.2, 285,  1900.00, 'Budget',    '+63 (077) 722-8890', 'https://www.trivago.com.ph/', 'Active'),
(6, 'Vitalis Villas Santiago',  'Santiago',   'Brgy. Sabangan, Santiago, Ilocos Sur',       9.5, 412, 12500.00, 'Luxury',    '+63 (077) 732-5500', 'https://www.trivago.com.ph/', 'Active');

INSERT INTO destination_hotels (destination_id, hotel_id, distance_km) VALUES
(1, 2, 0.20), (1, 4, 0.35), (1, 3, 0.50), (1, 5, 0.80),
(2, 4, 0.10), (2, 2, 0.25), (2, 3, 0.45),
(3, 2, 1.40), (3, 5, 1.20), (3, 1, 2.10),
(4, 1, 1.80), (4, 3, 2.50), (4, 5, 2.70),
(5, 1, 2.40), (5, 2, 3.60), (5, 3, 3.20),
(6, 6, 0.40), (6, 4, 21.50),
(7, 6, 12.00), (7, 2, 18.00),
(8, 6, 11.00), (8, 5, 26.00),
(9, 1, 3.50), (9, 5, 4.80), (9, 2, 5.20);

INSERT INTO tour_packages (package_id, title, subtitle, duration_days, base_price, budget_tier, transport_mode, is_featured, status, created_by) VALUES
(1, 'A Perfect Day in Ilocos Sur',
 'Experience Vigan''s UNESCO heritage, historic belfry, wildlife sanctuary, garden lunch, and coastal sunset in one seamless day.',
 1, 1850.00, 'Mid-Range', 'Tricycle', 1, 'Active', 1),
(2, '3-Day Heritage & Coastal Escape',
 'Deep-dive into Spanish-era architecture, highland waterfalls, UNESCO Baroque church, and turquoise coves.',
 3, 5400.00, 'Mid-Range', 'Mixed', 0, 'Active', 2);

INSERT INTO tour_package_stops (package_id, destination_id, day_number, stop_order, scheduled_time, activity_title, activity_description, tip) VALUES
(1, 1, 1, 1, '8:00 AM',  'Vigan Heritage Village', 'Start your day exploring the UNESCO-listed cobblestone streets before the midday crowds arrive.', 'Grab fresh Vigan empanada at Plaza Burgos.'),
(1, 3, 1, 2, '9:30 AM',  'Bantay Bell Tower',      'Climb the 16th-century watchtower for sweeping views of the Vigan cityscape and lush plains.', 'Best morning light for panoramic photos.'),
(1, 4, 1, 3, '11:00 AM', 'Baluarte Zoo',           'Meet exotic animals and wander the hilltop botanical gardens.', 'Catch the 11:30 AM interactive wildlife show.'),
(1, 5, 1, 4, '1:00 PM',  'Hidden Garden',          'Enjoy an authentic Ilocano lunch surrounded by lush tropical greenery and small waterfalls.', 'Order crispy bagnet and poqui-poqui.'),
(1, 6, 1, 5, '3:00 PM',  'Santiago Cove',          'Wind down with turquoise waters and dramatic cliffside views before sunset.', 'Bring swimwear and stay until golden hour.'),
(2, 1, 1, 1, '8:30 AM',  'Vigan Heritage & Calle Crisologo', 'Guided heritage walk and kalesa ride through Vigan''s historic core.', 'Visit Pagburnayan pottery workshop nearby.'),
(2, 8, 2, 1, '9:00 AM',  'Sta. Maria UNESCO Church & Pinsal Falls', 'Marvel at the hilltop Baroque church followed by a refreshing dip at Pinsal Falls.', 'Wear sturdy footwear for both steps and trails.'),
(2, 6, 3, 1, '10:00 AM', 'Santiago Cove Beach Relaxation', 'Unwind along the crescent beach before heading home with local pasalubong.', 'Try freshly grilled seafood by the cove.');

INSERT INTO customers (customer_id, full_name, dob, gender, nationality, email, phone, passport_number, passport_expiry, account_status) VALUES
(1, 'Juan Dela Cruz',   '1995-04-12', 'Male',   'Filipino', 'juan.delacruz@example.com', '+63 917 555 0101', 'P1234567A', '2030-05-01', 'Active'),
(2, 'Sofia Reyes',      '1998-09-23', 'Female', 'Filipino', 'sofia.reyes@example.com',   '+63 918 555 0202', 'P7654321B', '2029-11-15', 'Active'),
(3, 'Daniel Tanaka',    '1991-01-30', 'Male',   'Japanese', 'd.tanaka@example.jp',       '+81 90 1234 5678', 'TZ9988112', '2031-03-20', 'Active'),
(4, 'Camille Bautista', '1993-07-19', 'Female', 'Filipino', 'camille.b@example.com',     '+63 919 555 0404', 'P4455667C', '2028-08-10', 'Active');

INSERT INTO bookings (
    booking_id, booking_reference, customer_id, package_id, traveler_type, group_size,
    trip_duration_days, budget_tier, trip_type, travelers_count, origin_city, destination_city,
    departure_date, return_date, flight_class, seat_preference, travel_insurance,
    total_amount, booking_status, managed_by_admin_id, admin_notes
) VALUES
(1, 'ILS-2026-1001', 1, 1, 'Family', 4, 3, 'Mid-Range', 'Round-trip', 4, 'Manila', 'Ilocos Sur',
 '2026-12-20', '2026-12-23', 'Economy', 'Window', 1, 15200.00, 'Confirmed', 3, 'Family heritage holiday verified.'),
(2, 'ILS-2026-1002', 2, 2, 'Couple', 2, 3, 'Premium',   'Round-trip', 2, 'Cebu',   'Ilocos Sur',
 '2026-12-26', '2026-12-29', 'Business', 'Aisle', 1, 24100.00, 'Pending',   NULL, NULL),
(3, 'ILS-2026-1003', 3, NULL, 'Solo', 1, 4, 'Luxury',   'One-way',    1, 'Tokyo',  'Ilocos Sur',
 '2026-11-10', NULL,         'Economy', 'Window', 1, 39500.00, 'Completed', 1, 'Completed heritage and Santiago Cove tour.'),
(4, 'ILS-2026-1004', 4, NULL, 'Group', 5, 2, 'Budget',  'Round-trip', 5, 'Baguio', 'Ilocos Sur',
 '2026-12-18', '2026-12-20', 'Land Transport', 'Not Available (N/A)', 0, 7250.00, 'Confirmed', 3, 'Group weekend trip.');

INSERT INTO booking_destinations (booking_id, destination_id, planned_day) VALUES
(1, 1, 1), (1, 2, 1), (1, 3, 2), (1, 4, 2), (1, 5, 3),
(2, 1, 1), (2, 6, 2), (2, 8, 3),
(3, 1, 1), (3, 2, 1), (3, 6, 2), (3, 7, 3), (3, 8, 4),
(4, 2, 1), (4, 5, 1), (4, 9, 2);

INSERT INTO booking_accommodations (booking_id, hotel_id, custom_hotel_name, room_type, check_in_date, check_out_date, guests_count, meal_preference, special_requests, accommodation_cost) VALUES
(1, 2, NULL, 'Deluxe',   '2026-12-20', '2026-12-23', 4, 'Standard',   'Not Available (N/A)', 10800.00),
(2, 4, NULL, 'Suite',    '2026-12-26', '2026-12-29', 2, 'Standard',   'Not Available (N/A)', 21000.00),
(3, 6, NULL, 'Suite',    '2026-11-10', '2026-11-13', 1, 'Vegetarian', 'Not Available (N/A)', 37500.00),
(4, 3, NULL, 'Standard', '2026-12-18', '2026-12-20', 5, 'Standard',   'Not Available (N/A)',  3248.00);

INSERT INTO payments (booking_id, transaction_ref, payment_method, account_last4, billing_address, amount, payment_status, paid_at, verified_by_admin_id) VALUES
(1, 'TXN-20261201-1001', 'Credit Card', '4242', '123 Mabini St., Quezon City', 15200.00, 'Paid',    '2026-12-01 10:15:00', 3),
(2, 'TXN-20261210-1002', 'GCash',       '0202', '45 Osmena Blvd., Cebu City',  24100.00, 'Pending', NULL,                  NULL),
(3, 'TXN-20261102-1003', 'Credit Card', '8812', 'Shibuya-ku, Tokyo, Japan',    39500.00, 'Paid',    '2026-11-02 14:40:00', 1),
(4, 'TXN-20261205-1004', 'Debit Card',  '6671', 'Session Road, Baguio City',    7250.00, 'Paid',    '2026-12-05 09:30:00', 3);

INSERT INTO reviews (destination_id, customer_id, reviewer_name, reviewer_email, rating, comment, status, moderated_by_admin_id) VALUES
(1, 1, 'Juan Dela Cruz',   'juan.delacruz@example.com', 5, 'Walking through Vigan Heritage Village at dawn feels like stepping into a postcard. The kalesa ride was unforgettable.', 'Approved', 1),
(2, 3, 'Daniel Tanaka',    'd.tanaka@example.jp',       5, 'Calle Crisologo at dusk with all the warm lamps lit up is magical. Must try the Vigan empanada nearby.', 'Approved', 1),
(3, 2, 'Sofia Reyes',      'sofia.reyes@example.com',   5, 'The panoramic view from Bantay Bell Tower is worth every step. Very peaceful and well-preserved.', 'Approved', 2),
(4, 1, 'Juan Dela Cruz',   'juan.delacruz@example.com', 4, 'Our kids loved Baluarte Zoo. Clean grounds, great views, and free admission is a huge bonus.', 'Approved', 2),
(5, 4, 'Camille Bautista', 'camille.b@example.com',     5, 'Best bagnet and poqui-poqui in Vigan, surrounded by relaxing waterfalls and lush gardens.', 'Approved', 2),
(6, 3, 'Daniel Tanaka',    'd.tanaka@example.jp',       5, 'Santiago Cove has crystal-clear turquoise water and breathtaking cliffs. So peaceful compared to crowded resorts.', 'Approved', 1),
(7, 2, 'Sofia Reyes',      'sofia.reyes@example.com',   4, 'Refreshing hike and cool waterfalls at Pinsal Falls. Bring water shoes because the rocks can get slippery.', 'Approved', 2),
(8, 3, 'Daniel Tanaka',    'd.tanaka@example.jp',       5, 'Sta. Maria Church is an architectural masterpiece. Climbing the grand staircase rewards you with an incredible view.', 'Approved', 1),
(9, 4, 'Camille Bautista', 'camille.b@example.com',     4, 'Lovely dark volcanic sand and fiery orange sunset at Sta Catalina Beach.', 'Approved', 2),
(1, 4, 'Camille Bautista', 'camille.b@example.com',     5, 'Planning to return for the Kannawidan Festival. Everything is clean and welcoming.', 'Pending',  NULL);

INSERT INTO announcements (title, message, type, start_date, end_date, is_active, created_by_admin_id) VALUES
('Dry Season Heritage Tours Open',
 'Enjoy cool mornings and clear skies across Vigan, Bantay, and Santiago Cove. Book your customized Ilocos Sur itinerary online today.',
 'Event', '2026-11-01', '2027-04-30', 1, 1),
('Calle Crisologo Evening Kalesa Hours',
 'Motorized vehicles are restricted along Calle Crisologo daily. Guided kalesa rides operate from 6:00 AM to 9:00 PM.',
 'Advisory', '2026-01-01', '2027-12-31', 1, 2);

INSERT INTO admin_activity_logs (admin_id, action, entity_type, entity_id, details) VALUES
(1, 'SYSTEM_INIT',          'system',       NULL, 'Initialized normalized 3NF Ilocos Sur Tourism database schema.'),
(3, 'CONFIRM_BOOKING',      'booking',      1,    'Confirmed booking ILS-2026-1001 and verified Credit Card payment.'),
(1, 'COMPLETE_BOOKING',     'booking',      3,    'Marked booking ILS-2026-1003 as Completed.'),
(2, 'PUBLISH_ANNOUNCEMENT', 'announcement', 2,    'Published Calle Crisologo Evening Kalesa Hours advisory.');
