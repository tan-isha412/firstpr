import { Link } from 'react-router-dom';

// Optional contact address (Vercel env VITE_CONTACT_EMAIL). The site doesn't link the source repository.
const CONTACT = import.meta.env.VITE_CONTACT_EMAIL;

export default function Footer()
{
    return (
        <footer className="footer">
            <div className="footer-inner">
                <span>FirstPR helps you make your first open-source contribution. It never writes the fix for you.</span>
                <nav aria-label="Footer">
                    <Link to="/privacy">Privacy</Link>
                    {CONTACT && <a href={`mailto:${CONTACT}?subject=FirstPR%20problem`}>Report a problem</a>}
                </nav>
            </div>
        </footer>
    );
}
