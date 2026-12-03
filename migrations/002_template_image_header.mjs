// Image headers for WhatsApp templates. Images are stored in the database so
// they survive redeploys, and served publicly by an unguessable id so Meta can
// fetch them when it delivers a message.
export const name = "template_image_header";

export const statements = [
  `CREATE TABLE IF NOT EXISTS media_assets (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    public_id CHAR(32) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    data MEDIUMBLOB NOT NULL,
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_media_public (public_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `ALTER TABLE message_templates
     ADD COLUMN header_type ENUM('NONE','IMAGE') NOT NULL DEFAULT 'NONE' AFTER body,
     ADD COLUMN header_media_id INT UNSIGNED NULL AFTER header_type`,
];
