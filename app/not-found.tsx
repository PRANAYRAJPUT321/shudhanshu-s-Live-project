import Link from "next/link";
export default function NotFound() {
  return (
    <main className="main">
      <section className="card hero">
        <div className="eyebrow">404</div>
        <h1>Page not found</h1>
        <p className="lead">That page doesn&apos;t exist. <Link href="/">Back to the dashboard →</Link></p>
      </section>
    </main>
  );
}
