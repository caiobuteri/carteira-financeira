-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "wallet_type" AS ENUM ('USER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "transaction_type" AS ENUM ('SIGNUP_BONUS', 'DEPOSIT', 'TRANSFER', 'REVERSAL');

-- CreateEnum
CREATE TYPE "transaction_status" AS ENUM ('COMPLETED', 'REVERSED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "cpf_hash" CHAR(64) NOT NULL,
    "cpf_encrypted" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallets" (
    "id" UUID NOT NULL,
    "type" "wallet_type" NOT NULL,
    "owner_id" UUID,
    "system_code" VARCHAR(32),
    "balance" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_transactions" (
    "id" UUID NOT NULL,
    "type" "transaction_type" NOT NULL,
    "status" "transaction_status" NOT NULL,
    "amount" BIGINT NOT NULL,
    "source_wallet_id" UUID NOT NULL,
    "destination_wallet_id" UUID NOT NULL,
    "initiated_by_id" UUID NOT NULL,
    "description" VARCHAR(140),
    "reverses_id" UUID,
    "reversed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" BIGSERIAL NOT NULL,
    "transaction_id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "balance_after" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "user_id" UUID NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "response_status" INTEGER,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("user_id","key")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "aggregate_type" VARCHAR(64) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "event_type" VARCHAR(128) NOT NULL,
    "payload" JSONB NOT NULL,
    "trace_context" JSONB,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_events" (
    "consumer" VARCHAR(64) NOT NULL,
    "event_id" UUID NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("consumer","event_id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "title" VARCHAR(140) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_cpf_hash_key" ON "users"("cpf_hash");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_owner_id_key" ON "wallets"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_system_code_key" ON "wallets"("system_code");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_reverses_id_key" ON "ledger_transactions"("reverses_id");

-- CreateIndex
CREATE INDEX "ledger_transactions_source_wallet_id_created_at_idx" ON "ledger_transactions"("source_wallet_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_transactions_destination_wallet_id_created_at_idx" ON "ledger_transactions"("destination_wallet_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_wallet_id_id_idx" ON "ledger_entries"("wallet_id", "id" DESC);

-- CreateIndex
CREATE INDEX "ledger_entries_transaction_id_idx" ON "ledger_entries"("transaction_id");

-- CreateIndex
CREATE INDEX "idempotency_keys_created_at_idx" ON "idempotency_keys"("created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_source_wallet_id_fkey" FOREIGN KEY ("source_wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_destination_wallet_id_fkey" FOREIGN KEY ("destination_wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_initiated_by_id_fkey" FOREIGN KEY ("initiated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =============================================================================
-- Regras de integridade que o schema do Prisma não expressa.
-- O banco é a última linha de defesa: nem um bug na aplicação consegue gravar
-- um ledger inconsistente.
-- =============================================================================

-- Carteira de usuário: sempre com dono e saldo não negativo.
-- Carteira de sistema: sem dono e sem saldo materializado (o saldo é a soma dos lançamentos).
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_kind_consistency_chk" CHECK (
  ("type" = 'USER' AND "owner_id" IS NOT NULL AND "system_code" IS NULL AND "balance" IS NOT NULL AND "balance" >= 0)
  OR
  ("type" = 'SYSTEM' AND "owner_id" IS NULL AND "system_code" IS NOT NULL AND "balance" IS NULL)
);

ALTER TABLE "ledger_transactions"
  ADD CONSTRAINT "ledger_transactions_amount_positive_chk" CHECK ("amount" > 0),
  ADD CONSTRAINT "ledger_transactions_distinct_wallets_chk" CHECK ("source_wallet_id" <> "destination_wallet_id"),
  ADD CONSTRAINT "ledger_transactions_reversal_link_chk" CHECK (("type" = 'REVERSAL') = ("reverses_id" IS NOT NULL)),
  ADD CONSTRAINT "ledger_transactions_reversed_state_chk" CHECK (("status" = 'REVERSED') = ("reversed_at" IS NOT NULL));

ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_amount_nonzero_chk" CHECK ("amount" <> 0);

-- Lançamentos são append-only: correções acontecem por novos lançamentos (estorno),
-- nunca por UPDATE ou DELETE.
CREATE FUNCTION "ledger_entries_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "ledger_entries_append_only_trg"
  BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "ledger_entries_append_only"();

-- Partida dobrada: no COMMIT, a soma dos lançamentos de cada operação precisa ser zero.
-- É uma constraint trigger adiada (DEFERRABLE INITIALLY DEFERRED) porque os lançamentos
-- de uma operação são inseridos por comandos separados dentro da mesma transação.
CREATE FUNCTION "ledger_entries_must_balance"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  total BIGINT;
BEGIN
  SELECT COALESCE(SUM("amount"), 0) INTO total
  FROM "ledger_entries"
  WHERE "transaction_id" = NEW."transaction_id";

  IF total <> 0 THEN
    RAISE EXCEPTION 'ledger transaction % is unbalanced (sum = %)', NEW."transaction_id", total
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledger_entries_must_balance_trg"
  AFTER INSERT ON "ledger_entries"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "ledger_entries_must_balance"();

-- Uma operação registrada não muda, exceto pela transição COMPLETED -> REVERSED (estorno).
CREATE FUNCTION "ledger_transactions_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ledger_transactions cannot be deleted'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF (NEW."id", NEW."type", NEW."amount", NEW."source_wallet_id", NEW."destination_wallet_id",
      NEW."initiated_by_id", NEW."description", NEW."reverses_id", NEW."created_at")
     IS DISTINCT FROM
     (OLD."id", OLD."type", OLD."amount", OLD."source_wallet_id", OLD."destination_wallet_id",
      OLD."initiated_by_id", OLD."description", OLD."reverses_id", OLD."created_at") THEN
    RAISE EXCEPTION 'only the status of a ledger transaction can change'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF NOT (OLD."status" = 'COMPLETED' AND NEW."status" = 'REVERSED') THEN
    RAISE EXCEPTION 'invalid status transition: % -> %', OLD."status", NEW."status"
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ledger_transactions_guard_trg"
  BEFORE UPDATE OR DELETE ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION "ledger_transactions_guard"();

-- O relay do outbox só consulta eventos pendentes: índice parcial, pequeno e quente.
CREATE INDEX "outbox_events_pending_idx" ON "outbox_events" ("next_attempt_at")
  WHERE "published_at" IS NULL;

-- Carteira de sistema: contrapartida de depósitos e bônus de cadastro.
INSERT INTO "wallets" ("id", "type", "system_code", "balance", "created_at", "updated_at")
VALUES ('00000000-0000-7000-8000-000000000001', 'SYSTEM', 'CASH_IN', NULL, now(), now());
