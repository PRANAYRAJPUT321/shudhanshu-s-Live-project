"use client";
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <main className="main">
      <section className="card">
        <div className="eyebrow">Something went wrong</div>
        <h1>This view hit an error</h1>
        <p className="lead">{error.message}</p>
        <button className="btn primary mt" onClick={reset}>Try again</button>
      </section>
    </main>
  );
}
