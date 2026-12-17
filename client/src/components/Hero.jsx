export default function Hero()
{
    return (
        <section className="hero">
            <h1>Your first open-source PR, with a coach beside you whenever you need, wherever you need</h1>
            <p className="hero-sub">FirstPR finds beginner issues that are really free to take, explains them in plain English, and hints you through without writing the code for you.</p>
            <div className="hero-actions">
                <a className="btn-primary" href="/api/auth/github">Sign in with GitHub</a>
                <a href="#feed">Browse issues ↓</a>
            </div>

            <ol className="hero-steps">
                <li>🔎 Find: fresh good-first-issues that nobody has claimed</li>
                <li>🧭 Understand: a plain-English breakdown plus the files likely involved</li>
                <li>🎉 Merge: hints when you're stuck, and your PR tracked until it's merged</li>
            </ol>
        </section>
    );
}