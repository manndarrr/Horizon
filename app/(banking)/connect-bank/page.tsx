
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  LockKeyhole,
  ShieldCheck,
  Upload,
  FileSpreadsheet,
  X,
  RotateCcw,
  Trash2,
} from "lucide-react";

type DeletedAccount = {
  id: string;
  bank: string;
  account_type: string;
  account_mask: string;
};

type DialogType = "restore" | "delete" | null;

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const SUPPORTED_EXTENSIONS = [
  ".csv",
  ".xlsx",
  ".xls",
  ".pdf",
  ".docx",
];

const ACCEPTED_FILE_TYPES = [
  ".csv",
  ".xlsx",
  ".xls",
  ".pdf",
  ".docx",
  "text/csv",
  "application/pdf",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
].join(",");

export default function ConnectBankPage() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [importError, setImportError] = useState("");
  const [importSuccess, setImportSuccess] = useState("");
  const [isImporting, setIsImporting] = useState(false);

  const [deletedAccounts, setDeletedAccounts] = useState<DeletedAccount[]>([]);
  const [isLoadingDeleted, setIsLoadingDeleted] = useState(true);
  const [deletedLoadError, setDeletedLoadError] = useState("");

  const [selectedAccount, setSelectedAccount] =
    useState<DeletedAccount | null>(null);
  const [dialogType, setDialogType] = useState<DialogType>(null);

  const [restoreDigits, setRestoreDigits] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [actionError, setActionError] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    loadDeletedAccounts();
  }, []);

  async function loadDeletedAccounts() {
    setIsLoadingDeleted(true);
    setDeletedLoadError("");

    try {
      const response = await fetch("/api/accounts/archived", {
        method: "GET",
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to load deleted accounts."
        );
      }

      setDeletedAccounts(
        Array.isArray(result.accounts) ? result.accounts : []
      );
    } catch (error) {
      setDeletedLoadError(
        error instanceof Error
          ? error.message
          : "Unable to load deleted accounts."
      );
    } finally {
      setIsLoadingDeleted(false);
    }
  }

  function openDialog(
    account: DeletedAccount,
    type: Exclude<DialogType, null>
  ) {
    setSelectedAccount(account);
    setDialogType(type);
    setRestoreDigits("");
    setDeleteConfirmation("");
    setActionError("");
  }

  function closeDialog() {
    if (isProcessing) return;

    setDialogType(null);
    setSelectedAccount(null);
    setRestoreDigits("");
    setDeleteConfirmation("");
    setActionError("");
  }

  async function handleRestoreAccount() {
    if (!selectedAccount || restoreDigits.length !== 4) return;

    setIsProcessing(true);
    setActionError("");

    try {
      const response = await fetch("/api/accounts/restore", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          accountId: selectedAccount.id,
          accountMask: restoreDigits,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to restore this account.");
      }

      setDeletedAccounts((current) =>
        current.filter((account) => account.id !== selectedAccount.id)
      );

      setDialogType(null);
      setSelectedAccount(null);
      setRestoreDigits("");
      setActionError("");
      router.refresh();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setIsProcessing(false);
    }
  }

  async function handlePermanentDelete() {
    if (!selectedAccount || deleteConfirmation !== "DELETE") return;

    setIsProcessing(true);
    setActionError("");

    try {
      const response = await fetch("/api/accounts/archived", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          accountId: selectedAccount.id,
          confirmation: deleteConfirmation,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to permanently delete this account."
        );
      }

      setDeletedAccounts((current) =>
        current.filter((account) => account.id !== selectedAccount.id)
      );

      closeDialog();
      router.refresh();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setIsProcessing(false);
    }
  }

  function handleFileChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const selectedFile = event.target.files?.[0];

    setFileError("");
    setImportError("");
    setImportSuccess("");
    setFile(null);

    if (!selectedFile) return;

    const fileName = selectedFile.name.toLowerCase();

    const isSupportedFormat = SUPPORTED_EXTENSIONS.some((extension) =>
      fileName.endsWith(extension)
    );

    if (!isSupportedFormat) {
      setFileError(
        "Unsupported file format. Please select CSV, XLSX, XLS, PDF or DOCX."
      );
      event.target.value = "";
      return;
    }

    if (selectedFile.size === 0) {
      setFileError("The selected statement file is empty.");
      event.target.value = "";
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setFileError("File size must not exceed 10 MB.");
      event.target.value = "";
      return;
    }

    setFile(selectedFile);
  }

  function removeFile() {
    setFile(null);
    setFileError("");
    setImportError("");
    setImportSuccess("");

    const input = document.getElementById(
      "statement-file"
    ) as HTMLInputElement | null;

    if (input) input.value = "";
  }

  async function handleImport(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setImportError("");
    setImportSuccess("");

    if (!file) {
      setFileError("Please select a statement file first.");
      return;
    }

    const formElement = event.currentTarget;
    const formData = new FormData(formElement);

    setIsImporting(true);

    try {
      const response = await fetch("/api/accounts", {
        method: "POST",
        body: formData,
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to import your statement."
        );
      }

      setImportSuccess(
        `Successfully imported ${result.transactionCount} transactions.`
      );

      setFile(null);
      setFileError("");
      formRef.current?.reset();

      router.refresh();
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <>
      <header className="page-heading">
        <p>Connect an Indian bank</p>
        <span>
          Import your bank statement or explore secure,
          consent-based bank integration.
        </span>
      </header>

      {/* Deleted Accounts */}
      {!isLoadingDeleted && deletedAccounts.length > 0 && (
        <section className="connect-card deleted-accounts-card">
          <div className="deleted-accounts-heading">
            <div>
              <h2>Deleted accounts</h2>
              <p>
                Restore a previously deleted account or permanently
                remove it and its associated history.
              </p>
            </div>
            <span className="deleted-account-count">
              {deletedAccounts.length}
            </span>
          </div>

          <div className="deleted-account-list">
            {deletedAccounts.map((account) => (
              <div className="deleted-account-item" key={account.id}>
                <div className="deleted-account-info">
                  <div className="deleted-account-icon">
                    <Building2 size={19} />
                  </div>

                  <div>
                    <strong>{account.bank}</strong>
                    <span>{account.account_type} account</span>
                  </div>
                </div>

                <div className="deleted-account-actions">
                  <button
                    type="button"
                    className="button secondary deleted-restore-button"
                    onClick={() => openDialog(account, "restore")}
                  >
                    <RotateCcw size={15} />
                    Restore
                  </button>

                  <button
                    type="button"
                    className="button danger deleted-delete-button"
                    onClick={() => openDialog(account, "delete")}
                  >
                    <Trash2 size={15} />
                    Permanently Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Import Bank Statement */}
      <section className="connect-card import-card">
        <div className="connect-icon">
          <FileSpreadsheet />
        </div>

        <h2>Import bank statement</h2>

        <p>
          Upload your bank statement in your preferred file format.
          Horizon will extract the transaction information and
          prepare it for import.
        </p>

        <form
          ref={formRef}
          className="transfer-form import-form"
          onSubmit={handleImport}
        >
          <div className="form-section">
            <h2>Account information</h2>

            <p>
              Enter the basic details of the account
              associated with your statement.
            </p>

            <label>
              Bank name
              <input
                type="text"
                name="bank"
                placeholder="e.g. HDFC Bank"
                minLength={2}
                maxLength={80}
                required
                disabled={isImporting}
              />
            </label>

            <label>
              Account type
              <select
                name="accountType"
                required
                defaultValue=""
                disabled={isImporting}
              >
                <option value="" disabled>
                  Select account type
                </option>
                <option value="Savings">Savings</option>
                <option value="Current">Current</option>
              </select>
            </label>

            <label>
              Last four digits of account
              <input
                type="text"
                name="accountMask"
                placeholder="1234"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                required
                disabled={isImporting}
              />
            </label>

            <label>
              Current account balance (₹)
              <input
                type="number"
                name="balance"
                placeholder="e.g. 25000"
                min="0"
                step="0.01"
                required
                disabled={isImporting}
              />
            </label>
          </div>

          <div className="form-section">
            <h2>Upload statement</h2>

            <p>
              Choose a statement file. Horizon supports multiple
              formats, so you do not need to convert your statement
              into CSV first.
            </p>

            <label className="file-upload-area">
              <Upload size={25} />

              <strong>Choose your bank statement</strong>

              <span>
                CSV · XLSX · XLS · PDF · DOCX
              </span>

              <span>Maximum file size: 10 MB</span>

              <input
                id="statement-file"
                type="file"
                name="file"
                accept={ACCEPTED_FILE_TYPES}
                onChange={handleFileChange}
                required
                disabled={isImporting}
              />
            </label>

            {file && (
              <div className="selected-file">
                <FileSpreadsheet size={20} />

                <div>
                  <strong>{file.name}</strong>
                  <small>
                    {file.size >= 1024 * 1024
                      ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
                      : `${(file.size / 1024).toFixed(1)} KB`}
                  </small>
                </div>

                <button
                  type="button"
                  onClick={removeFile}
                  aria-label="Remove selected file"
                  disabled={isImporting}
                >
                  <X size={18} />
                </button>
              </div>
            )}

            {fileError && (
              <p className="error" role="alert">
                {fileError}
              </p>
            )}

            <div className="csv-format-info">
              <strong>Statement requirements</strong>

              <small>
                For best results, your statement should contain
                transaction dates, descriptions or narrations,
                and transaction amounts.
              </small>

              <small>
                Debit and credit columns are supported where
                recognised by the statement parser. Categories
                and transaction statuses can be inferred when
                they are not provided.
              </small>

              <small>
                Text-based PDFs and DOCX files containing
                transaction tables are supported. Scanned
                image-only PDFs may require OCR support.
              </small>
            </div>
          </div>

          <div className="import-notice">
            <LockKeyhole size={17} />
            Your statement will be processed securely.
            Never upload passwords, OTPs or PINs.
          </div>

          {importError && (
            <p className="error" role="alert">
              {importError}
            </p>
          )}

          {importSuccess && (
            <p className="success" role="status">
              {importSuccess}
            </p>
          )}

          <button
            type="submit"
            className="button primary"
            disabled={isImporting || !file}
          >
            {isImporting
              ? "Importing statement..."
              : "Import bank statement"}
          </button>

          <p className="import-development-note">
            Your statement is validated and converted into
            Horizon's transaction format before it is saved.
          </p>
        </form>
      </section>

      {/* Account Aggregator */}
      <section className="connect-card aa-card">
        <div className="connect-icon">
          <Building2 />
        </div>

        <h2>Account Aggregator integration</h2>

        <p>
          Horizon is also being prepared to support
          India's Account Aggregator ecosystem for
          accessing financial information with your
          explicit consent.
        </p>

        <div className="form-section">
          <h2>How will it work?</h2>

          <p>
            <ShieldCheck size={17} />
            You will approve the information access
            request through an authorised Account
            Aggregator.
          </p>

          <p>
            <LockKeyhole size={17} />
            Horizon will never ask for your bank password,
            UPI PIN, OTP or debit card PIN.
          </p>
        </div>

        <div className="success">
          Account Aggregator integration has not yet
          been configured. No bank account is connected
          through this option.
        </div>

        <small>
          Development status: Integration provider and
          sandbox credentials are yet to be configured.
        </small>
      </section>

      {/* Confirmation Dialogs */}
      {dialogType && selectedAccount && (
        <div
          className="account-dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <section
            className="account-confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-dialog-title"
          >
            <button
              type="button"
              className="account-dialog-close"
              onClick={closeDialog}
              disabled={isProcessing}
              aria-label="Close dialog"
            >
              <X size={19} />
            </button>

            {dialogType === "restore" ? (
              <>
                <div className="account-dialog-icon restore-dialog-icon">
                  <RotateCcw size={22} />
                </div>

                <h2 id="account-dialog-title">
                  Restore bank account
                </h2>

                <p>
                  You are restoring <strong>{selectedAccount.bank}</strong>{" "}
                  ({selectedAccount.account_type}).
                </p>

                <p>
                  Your existing transaction history and statement
                  records will remain associated with this account.
                </p>

                <label className="account-dialog-field">
                  Enter the last four digits of your account
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    placeholder="Enter 4 digits"
                    value={restoreDigits}
                    onChange={(event) =>
                      setRestoreDigits(
                        event.target.value.replace(/\D/g, "").slice(0, 4)
                      )
                    }
                    disabled={isProcessing}
                    autoFocus
                  />
                </label>

                {actionError && (
                  <p className="error account-dialog-error" role="alert">
                    {actionError}
                  </p>
                )}

                <div className="account-dialog-actions">
                  <button
                    type="button"
                    className="button secondary"
                    onClick={closeDialog}
                    disabled={isProcessing}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="button primary"
                    onClick={handleRestoreAccount}
                    disabled={isProcessing || restoreDigits.length !== 4}
                  >
                    {isProcessing ? "Restoring..." : "Confirm Restore"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="account-dialog-icon delete-dialog-icon">
                  <Trash2 size={22} />
                </div>

                <h2 id="account-dialog-title">
                  Permanently delete account?
                </h2>

                <p>
                  You are about to permanently delete{" "}
                  <strong>{selectedAccount.bank}</strong>{" "}
                  ({selectedAccount.account_type}).
                </p>

                <p className="account-delete-warning">
                  This action cannot be undone. The account and all
                  associated transactions and imported statement
                  records will be permanently removed.
                </p>

                <label className="account-dialog-field">
                  Type DELETE to confirm account deletion
                  <input
                    type="text"
                    placeholder="Type DELETE"
                    value={deleteConfirmation}
                    onChange={(event) =>
                      setDeleteConfirmation(event.target.value)
                    }
                    disabled={isProcessing}
                    autoComplete="off"
                    autoFocus
                  />
                </label>

                {actionError && (
                  <p className="error" role="alert">
                    {actionError}
                  </p>
                )}

                <div className="account-dialog-actions">
                  <button
                    type="button"
                    className="button secondary"
                    onClick={closeDialog}
                    disabled={isProcessing}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="button danger"
                    onClick={handlePermanentDelete}
                    disabled={
                      isProcessing || deleteConfirmation !== "DELETE"
                    }
                  >
                    {isProcessing ? "Deleting..." : "Permanently Delete"}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
