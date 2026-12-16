<?php
/**
 * Admin Session Authentication, CSRF Protection, and RBAC Authorization
 */
require_once __DIR__ . '/helpers.php';

function start_admin_session(): void {
    if (session_status() === PHP_SESSION_NONE) {
        $isHttps = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
        session_set_cookie_params([
            'lifetime' => 0,
            'path'     => '/',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_start();
    }
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(24));
    }
}

function get_current_admin(PDO $pdo): ?array {
    start_admin_session();
    if (empty($_SESSION['admin_id'])) {
        return null;
    }

    $stmt = $pdo->prepare(
        'SELECT a.admin_id, a.username, a.full_name, a.email, a.status, a.last_login_at,
                r.role_id, r.role_name, r.can_manage_admins, r.can_manage_tours,
                r.can_manage_bookings, r.can_manage_reviews, r.can_view_reports
         FROM admins a
         INNER JOIN admin_roles r ON a.role_id = r.role_id
         WHERE a.admin_id = :id AND a.status = "Active"
         LIMIT 1'
    );
    $stmt->execute([':id' => (int)$_SESSION['admin_id']]);
    $admin = $stmt->fetch();

    if (!$admin) {
        $_SESSION = [];
        return null;
    }

    return $admin;
}

function require_admin(PDO $pdo, ?string $requiredPermission = null, bool $verifyCsrf = false): array {
    $admin = get_current_admin($pdo);
    if (!$admin) {
        json_error('Authentication required. Please sign in to the Admin Portal.', 401);
    }

    if ($verifyCsrf && $_SERVER['REQUEST_METHOD'] !== 'GET') {
        $headerToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        $sessionToken = $_SESSION['csrf_token'] ?? '';
        if (!$sessionToken || !hash_equals($sessionToken, $headerToken)) {
            json_error('Invalid or missing CSRF token. Please refresh the page.', 403);
        }
    }

    if ($requiredPermission !== null && empty($admin[$requiredPermission])) {
        json_error('Access denied: Your role (' . $admin['role_name'] . ') lacks permission for this action.', 403);
    }

    return $admin;
}
