export default function TransferPage() {
  return (
    <>
      <header className="page-heading">
        <p>Payment transfers</p>
        <span>
          Send money securely through supported payment services.
        </span>
      </header>

      <section className="connect-card">
        <div className="connect-icon">
          <span>₹</span>
        </div>

        <h2>Payments are not available yet</h2>

        <p>
          Horizon is currently being prepared for Indian banking
          integrations. Real money transfers are not enabled.
        </p>

        <p>
          We will enable payments only after integrating an authorised
          payment provider and implementing the required security checks.
        </p>

        <small>
          Your bank account credentials and recipient payment details
          are not collected on this page.
        </small>
      </section>
    </>
  );
}
