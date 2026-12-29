import { Link } from 'react-router-dom';
import { usePageTitle } from '../utils/usePageTitle';

const CONTACT = import.meta.env.VITE_CONTACT_EMAIL;   // optional, set in Vercel

// Plain-language privacy notice. Keep it true: update it whenever what FirstPR stores or sends changes.
export default function PrivacyPage()
{
    usePageTitle('Privacy');
    return (
        <article className="legal" aria-labelledby="privacy-title">
            <h1 id="privacy-title">Privacy</h1>
            <p className="lede">FirstPR keeps as little about you as it can. This page lists all of it.</p>

            <h2>What FirstPR keeps</h2>
            <ul>
                <li><strong>From GitHub, when you sign in:</strong> your GitHub user ID, username and avatar link. Only your public profile: FirstPR asks GitHub for no extra permissions, so it can't see your email, your private repositories, or change anything on GitHub. The sign-in token GitHub gives FirstPR is used once to read that profile and then thrown away.</li>
                <li><strong>Your choices:</strong> the languages you picked and how much help you want.</li>
                <li><strong>Your work:</strong> the issues you saved, their status, the hints you opened, your chat questions and answers (the last 40 per issue), and the pull request FirstPR found for you on GitHub.</li>
                <li><strong>A daily counter</strong> of how many AI uses you have left.</li>
                <li><strong>The repositories you used AI uses to read,</strong> so you get them back if a read fails, and never pay for the same repository twice.</li>
            </ul>
            <p>Explanations of issues and the index of a repository's code are about public GitHub content. Everyone can read them, also without an account, and they contain nothing about you or who asked for them. FirstPR also counts how much AI the whole site uses each day (numbers only, nothing about who used it).</p>

            <h2>Who else is involved</h2>
            <ul>
                <li><strong>Google (Gemini API)</strong> writes explanations, hints and chat answers. It receives the issue's text, your chat questions, and parts of the repository's public code. It does not receive your name or GitHub account. FirstPR uses Gemini's free tier, and on that tier <a href="https://aistudio.google.com/docs/terms" target="_blank" rel="noreferrer">Google's terms</a> let Google use what it receives to improve its products, which can include people reviewing it. So please don't put passwords, keys or personal details in your questions.</li>
                <li><strong>GitHub</strong>, where FirstPR reads public issues, code and pull requests.</li>
                <li><strong>Hosting:</strong> the website runs on Vercel, the server on Amazon Web Services in Mumbai, and the database on MongoDB Atlas.</li>
                <li><strong>Vercel Web Analytics</strong> counts visits, so FirstPR can see which pages people use. For each page you open, Vercel gets the page, the time, the site you came from, your approximate location (country, region and city), and your browser, system and type of device. It does not get your GitHub account or which issue you opened. It uses no cookies. To count one visitor once, it makes a code from the request and deletes it after 24 hours.</li>
            </ul>
            <p>FirstPR has no ads, and it never sells your data. It shares data only with the services on this list.</p>

            <h2>Cookies and logs</h2>
            <p>One cookie keeps you signed in for 7 days, and a second one lasts 10 minutes while you sign in with GitHub. After you log out, a third one (30 days) makes the next sign-in ask which GitHub account to use. There are no other cookies.</p>
            <p>The server logs each request (the page, the time, your user ID and your IP address) to catch errors and abuse. Logs are deleted after 30 days.</p>

            <h2>Deleting your data</h2>
            <p>You can remove any saved issue, with its hints and chat, from <Link to="/my">My issues</Link>.{CONTACT
                ? <> To have your whole account removed, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a> and it's done within 7 days.</>
                : null}</p>
            <p>To also remove FirstPR from your GitHub account, open GitHub's <a href="https://github.com/settings/applications" target="_blank" rel="noreferrer">Settings → Applications</a> and revoke it.</p>

            <h2>Who can use FirstPR</h2>
            <p>You need to be 18 or older. Google's terms for the Gemini API, which FirstPR uses, require it.</p>

            <h2>Questions</h2>
            <p>FirstPR is a student project.</p>
            {CONTACT && <p>For any other question about your data, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>}
            <p className="meta">Last updated 29 December 2026.</p>
        </article>
    );
}
