CREATE TABLE `cart_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`productId` int NOT NULL,
	`quantity` int NOT NULL DEFAULT 1,
	`size` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `cart_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`orderId` int NOT NULL,
	`productId` int NOT NULL,
	`quantity` int NOT NULL DEFAULT 1,
	`size` text NOT NULL,
	`price` int NOT NULL,
	`productName` text NOT NULL,
	`imageUrl` text NOT NULL,
	CONSTRAINT `order_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`status` enum('pending','confirmed','shipped','delivered','cancelled') NOT NULL DEFAULT 'pending',
	`total` int NOT NULL,
	`shippingName` text NOT NULL,
	`shippingPhone` text NOT NULL,
	`shippingCity` text NOT NULL,
	`shippingAddress` text NOT NULL,
	`shippingZip` text,
	`shippingNotes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `orders_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` text NOT NULL,
	`brand` text NOT NULL,
	`slug` text NOT NULL,
	`description` text NOT NULL,
	`price` int NOT NULL,
	`compareAtPrice` int,
	`imageUrl` text NOT NULL,
	`category` text NOT NULL,
	`colorway` text,
	`rating` int NOT NULL DEFAULT 50,
	`reviewCount` int NOT NULL DEFAULT 0,
	`isNew` int NOT NULL DEFAULT 0,
	`isBestSeller` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `products_id` PRIMARY KEY(`id`)
);
