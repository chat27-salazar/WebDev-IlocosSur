# Ilocos Sur Tourism Portal & Admin Management System

A full-stack tourism web application and integrated Role-Based Admin CMS built with **HTML5, CSS3, Vanilla JavaScript, PHP (PDO), and MySQL (3NF)**.

## Project Structure

```text
WebDev-IlocosSur/
├── html/
│   ├── index.html                      # Public Tourism Portal
│   ├── planner.html                    # 6-Step Trip Planner & Booking Wizard
│   └── admin.html                      # Dedicated RBAC Admin Portal
├── css/
│   ├── styles.css                      # Public portal styles
│   ├── planner.css                     # Trip planner styles
│   └── admin.css                       # Admin workspace styles
├── js/
│   ├── portal.js                       # Public portal controller
│   ├── planner.js                      # Trip planner & booking controller
│   └── admin.js                        # Admin CRUD, moderation & reports SPA
├── images/                             # Destination & map image assets
├── backend/
│   ├── config/
│   │   ├── config.php                  # Database configuration
│   │   └── db.php                      # Shared PDO MySQL connection
│   ├── includes/
│   │   ├── auth.php                    # Admin session, CSRF & RBAC guards
│   │   └── helpers.php                 # Validation, JSON & audit log helpers
│   └── api/
│       ├── public_api.php              # Public API, reviews & booking lookup
│       ├── booking_handler.php         # Transactional booking handler
│       ├── admin_auth.php              # Admin login, logout & session check
│       └── admin_api.php               # Full Admin CRUD, analytics & CSV export
├── database/
│   └── ilocos_sur_db.sql               # 16-table 3NF schema, 3 views & seed data
└── docs/
    ├── CRITERIA (DBA Final Project).pdf
    └── DBA_FINAL_PROJECT_DOCUMENTATION.md
```

## Quick Setup

1. Start **MySQL** and import **`database/ilocos_sur_db.sql`**:
   ```bash
   mysql -u root -p < database/ilocos_sur_db.sql
   ```
2. Verify database credentials in `backend/config/config.php`.
3. Start the local PHP server from the project root:
   ```bash
   php -S localhost:8000
   ```
4. Open in your browser:
   - **Public Portal:** `http://localhost:8000/html/index.html`
   - **Trip Planner:** `http://localhost:8000/html/planner.html`
   - **Admin Portal:** `http://localhost:8000/html/admin.html`

## Seeded Demo Credentials

| Role | Username | Password |
|---|---|---|
| Super Admin | `admin` | `password` |
| Tour Manager | `tourmanager` | `password` |
| Booking Officer | `bookingofficer` | `password` |

**Sample Booking Lookup (Public Portal → My Booking):**
- Reference: `ILS-2026-1001`
- Email: `juan.delacruz@example.com`
