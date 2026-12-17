import {Link} from 'react-router-dom';
export default function NotFoundPage()
{
    return(
        <section className="not-found">
            <h1>404 Not Found</h1>
            <p>This page does not exist</p>
            <p className="muted">This link might be broken, unavailable or under repair</p>
            <Link className="btn-primary" to='/'>Back to issues</Link>
        </section>
    )
}