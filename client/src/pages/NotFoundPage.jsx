import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export default function NotFoundPage()
{
    return (
        <section className="narrow not-found" aria-labelledby="nf-title">
            <p className="code">404</p>
            <h1 id="nf-title">This trail doesn't go anywhere.</h1>
            <p>The link may be old or mistyped. The issues are this way.</p>
            <Link className="btn btn-primary" to="/"><ArrowLeft size={16} aria-hidden="true" /> Back to issues</Link>
        </section>
    );
}
