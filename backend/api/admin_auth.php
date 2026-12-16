<?php
/**
 * Admin Authentication Endpoints (Login, Logout, Current Session)
 */
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../includes/auth.php';

start_admin_session();
$action = $_GET['action'] ?? 'me';

try {
    switch ($action) {
        case 'login':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                json_error('Method Not Allowed', 405);
            }
            $input = read_json_body();
            $username = clean_str($input['username'] ?? '', 100);
            $password = (string)($input['password'] ?? '');

            if ($username === '' || $password === '') {
                json_error('Username and password are required.', 400);
            }

            $stmt = $pdo->prepare(
                'SELECT a.admin_id, a.username, a.full_name, a.email, a.password_hash, a.status,
                        r.role_id, r.role_name, r.can_manage_admins, r.can_manage_tours,
                        r.can_manage_bookings, r.can_manage_reviews, r.can_view_reports
                 FROM admins a
                 INNER JOIN admin_roles r ON a.role_id = r.role_id
                 WHERE a.username = :u OR a.email = :e
                 LIMIT 1'
            );
            $stmt->execute([':u' => $username, ':e' => $username]);
            $admin = $stmt->fetch();

            if (!$admin || !password_verify($password, $admin['password_hash'])) {
                json_error('Invalid username or password.', 401);
            }

            if ($admin['status'] !== 'Active') {
                json_error('This administrator account is currently ' . strtolower($admin['status']) . '.', 403);
            }

            session_regenerate_id(true);
            $_SESSION['admin_id'] = (int)$admin['admin_id'];
            $_SESSION['csrf_token'] = bin2hex(random_bytes(24));

            $upd = $pdo->prepare('UPDATE admins SET last_login_at = NOW() WHERE admin_id = :id');
            $upd->execute([':id' => (int)$admin['admin_id']]);

            log_admin_action($pdo, (int)$admin['admin_id'], 'ADMIN_LOGIN', 'admin', (int)$admin['admin_id'], 'Signed in to Admin Portal.');

            unset($admin['password_hash']);
            json_success([
                'admin'      => $admin,
                'csrf_token' => $_SESSION['csrf_token'],
            ], 'Welcome back, ' . $admin['full_name'] . '!');
            break;

        case 'logout':
            if (!empty($_SESSION['admin_id'])) {
                log_admin_action($pdo, (int)$_SESSION['admin_id'], 'ADMIN_LOGOUT', 'admin', (int)$_SESSION['admin_id'], 'Signed out of Admin Portal.');
            }
            $_SESSION = [];
            if (ini_get('session.use_cookies')) {
                $params = session_get_cookie_params();
                setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
            }
            session_destroy();
            json_success([], 'Logged out successfully.');
            break;

        case 'me':
            $admin = get_current_admin($pdo);
            if (!$admin) {
                json_error('Not authenticated.', 401);
            }
            json_success([
                'admin'      => $admin,
                'csrf_token' => $_SESSION['csrf_token'],
            ]);
            break;

        default:
            json_error('Unknown auth action.', 400);
    }
} catch (PDOException $e) {
    error_log('admin_auth error: ' . $e->getMessage());
    json_error('Authentication service error.', 500);
}
