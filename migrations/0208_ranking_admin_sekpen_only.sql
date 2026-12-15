-- Batasi modul Kejuaraan & Prestasi (/dashboard/akademik/ranking) khusus admin & sekpen.
UPDATE fitur_akses
SET roles = '["admin","sekpen"]',
    updated_at = datetime('now')
WHERE href = '/dashboard/akademik/ranking';
