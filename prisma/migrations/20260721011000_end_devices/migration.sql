-- CreateTable
CREATE TABLE `end_devices` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ip` VARCHAR(50) NOT NULL,
    `hostname` VARCHAR(100) NULL,
    `mac` VARCHAR(20) NULL,
    `ap` VARCHAR(50) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `end_devices_ip_ap_key`(`ip`, `ap`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

