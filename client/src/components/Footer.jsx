import { Link } from 'react-router-dom';

const REPO = 'https://github.com/tan-isha412/firstpr';

export default function Footer()
{
    return (
        <footer className="footer">
            <div className="footer-inner">
                <span>FirstPR helps you make your first open-source contribution. It never writes the fix for you.</span>
                <nav aria-label="Footer">
                    <Link to="/privacy">Privacy</Link>
                    <a href={REPO} target="_blank" rel="noreferrer">Source code</a>
                    <a href={`${REPO}/issues/new`} target="_blank" rel="noreferrer">Report a problem</a>
                </nav>
            </div>
        </footer>
    );
}
