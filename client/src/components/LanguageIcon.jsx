// The file icon that code editors show for this language. The name is always next to it.
export default function LanguageIcon({ language })
{
    return <img className="lang-icon" src={`/languages/${language}.svg`} alt="" width="24" height="24" />;
}
