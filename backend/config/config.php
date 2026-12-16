<?php
/**
 * Database & Application Configuration
 * Uses environment variables when available, with local development defaults.
 */
return [
    'db_host' => getenv('ILOCOS_DB_HOST') ?: 'localhost',
    'db_port' => getenv('ILOCOS_DB_PORT') ?: '3306',
    'db_name' => getenv('ILOCOS_DB_NAME') ?: 'ilocos_sur_db',
    'db_user' => getenv('ILOCOS_DB_USER') ?: 'root',
    'db_pass' => getenv('ILOCOS_DB_PASS') !== false ? getenv('ILOCOS_DB_PASS') : 'jaime1967',
    'app_debug' => (getenv('ILOCOS_APP_DEBUG') ?: 'false') === 'true',
];
