/** A thin right arrow for text links ("How it works →"). */
export default function ArrowRight({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 20 10" width="1.25em" height="0.625em" className={className}>
      <path d="M0 5h18.5M14.5 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}
