
-- ============================================================
-- 1. Track imported bank statements
-- ============================================================

CREATE TABLE public.statement_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE CASCADE,

  account_id uuid NOT NULL
    REFERENCES public.accounts(id) ON DELETE CASCADE,

  file_hash text NOT NULL
    CHECK (file_hash ~ '^[a-f0-9]{64}$'),

  transaction_count integer NOT NULL
    CHECK (transaction_count > 0),

  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT statement_imports_unique_file
    UNIQUE (user_id, file_hash)
);


-- ============================================================
-- 2. Enable Row Level Security
-- ============================================================

ALTER TABLE public.statement_imports
ENABLE ROW LEVEL SECURITY;


-- ============================================================
-- 3. Secure account ownership helper
-- ============================================================

CREATE OR REPLACE FUNCTION public.owns_account(
  p_account_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.accounts AS a
    WHERE a.id = p_account_id
      AND a.user_id = (SELECT auth.uid())
  );
$function$;

ALTER FUNCTION public.owns_account(uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.owns_account(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.owns_account(uuid)
TO authenticated;


-- ============================================================
-- 4. Statement imports INSERT policy
-- ============================================================

CREATE POLICY "Users insert their own statement imports"
ON public.statement_imports
FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND public.owns_account(account_id)
);


-- ============================================================
-- 5. Atomic bank statement import function
-- ============================================================

CREATE OR REPLACE FUNCTION public.import_bank_statement(
  p_bank text,
  p_account_type text,
  p_account_mask text,
  p_balance numeric,
  p_monthly_spend numeric,
  p_spending_limit numeric,
  p_tone text,
  p_file_hash text,
  p_transactions jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$

DECLARE
  v_user_id uuid;
  v_account_id uuid;
  v_transaction_count integer;
  v_inserted_count integer;

  v_transaction jsonb;
  v_date text;
  v_description text;
  v_amount_text text;
  v_category text;
  v_status text;

BEGIN

  -- ----------------------------------------------------------
  -- Authentication
  -- ----------------------------------------------------------

  v_user_id := auth.uid();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED';
  END IF;


  -- ----------------------------------------------------------
  -- Verify user profile
  -- ----------------------------------------------------------

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = v_user_id
  ) THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;


  -- ----------------------------------------------------------
  -- Validate account details
  -- ----------------------------------------------------------

  IF p_bank IS NULL
     OR char_length(trim(p_bank)) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'INVALID_BANK_NAME';
  END IF;

  IF p_account_type IS NULL
     OR p_account_type NOT IN ('Savings', 'Current') THEN
    RAISE EXCEPTION 'INVALID_ACCOUNT_TYPE';
  END IF;

  IF p_account_mask IS NULL
     OR p_account_mask !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'INVALID_ACCOUNT_MASK';
  END IF;

  IF p_balance IS NULL
     OR p_balance < 0
     OR p_balance > 999999999999.99 THEN
    RAISE EXCEPTION 'INVALID_BALANCE';
  END IF;

  IF p_monthly_spend IS NULL
     OR p_monthly_spend < 0
     OR p_monthly_spend > 999999999999.99
     OR p_spending_limit IS NULL
     OR p_spending_limit < 0
     OR p_spending_limit > 999999999999.99 THEN
    RAISE EXCEPTION 'INVALID_SPENDING_VALUES';
  END IF;

  IF p_tone IS NULL
     OR p_tone NOT IN ('blue', 'violet') THEN
    RAISE EXCEPTION 'INVALID_ACCOUNT_TONE';
  END IF;

  IF p_file_hash IS NULL
     OR p_file_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'INVALID_FILE_HASH';
  END IF;


  -- ----------------------------------------------------------
  -- Validate transaction payload
  -- ----------------------------------------------------------

  IF jsonb_typeof(p_transactions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'INVALID_TRANSACTIONS';
  END IF;

  v_transaction_count := jsonb_array_length(p_transactions);

  IF v_transaction_count < 1
     OR v_transaction_count > 5000 THEN
    RAISE EXCEPTION 'INVALID_TRANSACTION_COUNT';
  END IF;


  -- ----------------------------------------------------------
  -- Validate every transaction before inserting records
  -- ----------------------------------------------------------

  FOR v_transaction IN
    SELECT value
    FROM jsonb_array_elements(p_transactions)
  LOOP

    IF jsonb_typeof(v_transaction) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_TRANSACTION_ROW';
    END IF;

    v_date := v_transaction->>'transaction_date';
    v_description := v_transaction->>'description';
    v_amount_text := v_transaction->>'amount';
    v_category := v_transaction->>'category';
    v_status := v_transaction->>'status';


    -- Validate date format and calendar date

    IF v_date IS NULL
       OR v_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION 'INVALID_TRANSACTION_DATE';
    END IF;

    BEGIN
      IF to_char(v_date::date, 'YYYY-MM-DD') <> v_date THEN
        RAISE EXCEPTION 'INVALID_TRANSACTION_DATE';
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE EXCEPTION 'INVALID_TRANSACTION_DATE';
    END;


    -- Validate description

    IF v_description IS NULL
       OR char_length(trim(v_description)) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'INVALID_TRANSACTION_DESCRIPTION';
    END IF;


    -- Validate amount

    IF v_amount_text IS NULL
       OR v_amount_text !~ '^-?[0-9]{1,12}(\.[0-9]{1,2})?$' THEN
      RAISE EXCEPTION 'INVALID_TRANSACTION_AMOUNT';
    END IF;

    IF v_amount_text::numeric = 0
       OR abs(v_amount_text::numeric) > 999999999999.99 THEN
      RAISE EXCEPTION 'INVALID_TRANSACTION_AMOUNT';
    END IF;


    -- Validate category

    IF v_category IS NULL
       OR char_length(trim(v_category)) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'INVALID_TRANSACTION_CATEGORY';
    END IF;


    -- Validate status

    IF v_status IS NULL
       OR v_status NOT IN ('Completed', 'Pending', 'Declined') THEN
      RAISE EXCEPTION 'INVALID_TRANSACTION_STATUS';
    END IF;

  END LOOP;


  -- ----------------------------------------------------------
  -- Create bank account
  -- ----------------------------------------------------------

  INSERT INTO public.accounts (
    user_id,
    bank,
    account_type,
    account_mask,
    balance,
    monthly_spend,
    spending_limit,
    tone
  )
  VALUES (
    v_user_id,
    p_bank,
    p_account_type,
    p_account_mask,
    p_balance,
    p_monthly_spend,
    p_spending_limit,
    p_tone
  )
  RETURNING id INTO v_account_id;


  -- ----------------------------------------------------------
  -- TEMPORARY DIAGNOSTIC CHECKS
  -- ----------------------------------------------------------

  IF auth.uid() IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'DIAGNOSTIC: AUTH_UID_MISMATCH';
  END IF;

  IF NOT public.owns_account(v_account_id) THEN
    RAISE EXCEPTION 'DIAGNOSTIC: ACCOUNT_OWNERSHIP_CHECK_FAILED';
  END IF;


  -- ----------------------------------------------------------
  -- Record statement import and prevent duplicate imports
  -- ----------------------------------------------------------

  INSERT INTO public.statement_imports (
    user_id,
    account_id,
    file_hash,
    transaction_count
  )
  VALUES (
    v_user_id,
    v_account_id,
    p_file_hash,
    v_transaction_count
  )
  ON CONFLICT (user_id, file_hash) DO NOTHING;

  GET DIAGNOSTICS v_inserted_count = ROW_COUNT;

  IF v_inserted_count = 0 THEN
    RAISE EXCEPTION 'STATEMENT_ALREADY_IMPORTED';
  END IF;


  -- ----------------------------------------------------------
  -- Insert transactions
  -- ----------------------------------------------------------

  INSERT INTO public.transactions (
    account_id,
    merchant,
    amount,
    status,
    category,
    occurred_at
  )
  SELECT
    v_account_id,
    t.description,
    t.amount,
    t.status,
    t.category,
    t.transaction_date::date::timestamp
      AT TIME ZONE 'Asia/Kolkata'

  FROM jsonb_to_recordset(p_transactions) AS t(
    transaction_date text,
    description text,
    amount numeric,
    category text,
    status text
  );


  -- ----------------------------------------------------------
  -- Return newly created account ID
  -- ----------------------------------------------------------

  RETURN v_account_id;

END;

$function$;


-- ============================================================
-- 6. Restrict function execution permissions
-- ============================================================

REVOKE ALL ON FUNCTION public.import_bank_statement(
  text,
  text,
  text,
  numeric,
  numeric,
  numeric,
  text,
  text,
  jsonb
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.import_bank_statement(
  text,
  text,
  text,
  numeric,
  numeric,
  numeric,
  text,
  text,
  jsonb
) TO authenticated;
