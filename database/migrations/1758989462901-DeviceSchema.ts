import { MigrationInterface, QueryRunner } from "typeorm";

export class DeviceSchema1758989462901 implements MigrationInterface {
    name = 'DeviceSchema1758989462901'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "devices" ("id" SERIAL NOT NULL, "device_name" character varying NOT NULL, "username" character varying NOT NULL, "password_hash" character varying NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_cd694240ae46fb296e6b6a9627c" UNIQUE ("device_name"), CONSTRAINT "UQ_c298f7b327aa87839921203c739" UNIQUE ("username"), CONSTRAINT "PK_b1514758245c12daf43486dd1f0" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "idx_device_name" ON "devices" ("device_name") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "idx_device_username" ON "devices" ("username") `);
        await queryRunner.query(`CREATE TYPE "public"."device_activity_event_type_enum" AS ENUM('connect', 'disconnect', 'publish', 'subscribe', 'unsubscribe', 'auth_success', 'auth_failed')`);
        await queryRunner.query(`CREATE TABLE "device_activity" ("id" SERIAL NOT NULL, "device_id" integer, "event_type" "public"."device_activity_event_type_enum" NOT NULL, "topic" character varying, "payload" text, "remote_addr" character varying, "timestamp" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_91db67ad912b4d85022712ee2ff" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "idx_device_activity_event_type" ON "device_activity" ("event_type") `);
        await queryRunner.query(`CREATE INDEX "idx_device_activity_timestamp" ON "device_activity" ("timestamp") `);
        await queryRunner.query(`CREATE INDEX "idx_device_activity_device_id" ON "device_activity" ("device_id") `);
        await queryRunner.query(`ALTER TABLE "device_activity" ADD CONSTRAINT "FK_42158cf03c4b4688cd58eca6e9f" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "device_activity" DROP CONSTRAINT "FK_42158cf03c4b4688cd58eca6e9f"`);
        await queryRunner.query(`DROP INDEX "public"."idx_device_activity_device_id"`);
        await queryRunner.query(`DROP INDEX "public"."idx_device_activity_timestamp"`);
        await queryRunner.query(`DROP INDEX "public"."idx_device_activity_event_type"`);
        await queryRunner.query(`DROP TABLE "device_activity"`);
        await queryRunner.query(`DROP TYPE "public"."device_activity_event_type_enum"`);
        await queryRunner.query(`DROP INDEX "public"."idx_device_username"`);
        await queryRunner.query(`DROP INDEX "public"."idx_device_name"`);
        await queryRunner.query(`DROP TABLE "devices"`);
    }

}
