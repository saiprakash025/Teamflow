export default function ReviewerStatus({ reviewers, reviews }) {
  const approvedCount = reviews.filter((r) => r.decision === 'approved').length;

  function statusFor(reviewerId) {
    const review = reviews.find((r) => (r.reviewer._id || r.reviewer) === reviewerId);
    if (!review) return 'pending';
    return review.decision;
  }

  return (
    <div>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
        {approvedCount} / {reviewers.length} Approved
      </div>
      {reviewers.map((r) => {
        const status = statusFor(r._id);
        const comment = reviews.find((v) => (v.reviewer._id || v.reviewer) === r._id)?.comment;
        return (
          <div key={r._id}>
            <div className="reviewer-row">
              <span>{r.name}</span>
              <span className={`badge badge-${status}`}>{status}</span>
            </div>
            {comment && <p className="disabled-note" style={{ marginTop: 0 }}>{comment}</p>}
          </div>
        );
      })}
    </div>
  );
}
