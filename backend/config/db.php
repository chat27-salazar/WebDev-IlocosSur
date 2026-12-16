<?php
/**
 * Shared PDO Database Connection (MySQL / MariaDB)
 */
$config = require __DIR__ . '/config.php';

try {
    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
        $config['db_host'],
        $config['db_port'],
        $config['db_name']
    );

    $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
} catch (PDOException $e) {
    error_log('Database connection error: ' . $e->getMessage());
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    $msg = $config['app_debug']
        ? 'Database connection failed: ' . $e->getMessage()
        : 'Unable to connect to the database. Please verify MySQL is running and ilocos_sur_db.sql is imported.';
    echo json_encode(['status' => 'error', 'message' => $msg]);
    exit;
}
