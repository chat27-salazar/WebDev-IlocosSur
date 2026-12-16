<?php
/**
 * Shared JSON, Validation, and Audit Logging Helpers
 */

function send_json(array $payload, int $statusCode = 200): void {
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function json_success(array $data = [], string $message = 'OK', int $statusCode = 200): void {
    send_json(array_merge(['status' => 'success', 'message' => $message], $data), $statusCode);
}

function json_error(string $message, int $statusCode = 400, array $extra = []): void {
    send_json(array_merge(['status' => 'error', 'message' => $message], $extra), $statusCode);
}

function read_json_body(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function clean_str($value, int $maxLen = 255): string {
    $str = trim((string)($value ?? ''));
    if (function_exists('mb_substr')) {
        return mb_substr($str, 0, $maxLen, 'UTF-8');
    }
    return substr($str, 0, $maxLen);
}

function is_valid_date(?string $date): bool {
    if (!$date) {
        return false;
    }
    $d = DateTime::createFromFormat('Y-m-d', $date);
    return $d !== false && $d->format('Y-m-d') === $date;
}

function generate_booking_reference(PDO $pdo): string {
    $year = date('Y');
    for ($i = 0; $i < 10; $i++) {
        $rand = str_pad((string)random_int(1000, 9999), 4, '0', STR_PAD_LEFT);
        $ref = "ILS-{$year}-{$rand}";
        $stmt = $pdo->prepare('SELECT 1 FROM bookings WHERE booking_reference = :ref LIMIT 1');
        $stmt->execute([':ref' => $ref]);
        if (!$stmt->fetch()) {
            return $ref;
        }
    }
    return 'ILS-' . $year . '-' . strtoupper(bin2hex(random_bytes(3)));
}

function generate_transaction_ref(): string {
    return 'TXN-' . date('Ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
}

function extract_last4(?string $account): ?string {
    $digits = preg_replace('/\D+/', '', (string)($account ?? ''));
    if ($digits === '') {
        return null;
    }
    return substr($digits, -4);
}

function log_admin_action(PDO $pdo, ?int $adminId, string $action, string $entityType, ?int $entityId, string $details): void {
    try {
        $stmt = $pdo->prepare(
            'INSERT INTO admin_activity_logs (admin_id, action, entity_type, entity_id, details)
             VALUES (:admin_id, :action, :entity_type, :entity_id, :details)'
        );
        $stmt->execute([
            ':admin_id'    => $adminId,
            ':action'      => clean_str($action, 80),
            ':entity_type' => clean_str($entityType, 50),
            ':entity_id'   => $entityId,
            ':details'     => clean_str($details, 255),
        ]);
    } catch (PDOException $e) {
        error_log('Audit log write failed: ' . $e->getMessage());
    }
}
