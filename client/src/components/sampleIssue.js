// The one made-up issue that the signed-out page follows, from the first screen to the pull request.
// GitHub user names can't contain an underscore, so this can never be somebody's real repository. Never link to it.
// \u00a0 (a space that doesn't break) keeps the sum on one line.
export const SAMPLE = {
    owner: 'math_is_hard',
    name: 'calculator',
    number: 4,
    title: 'Calculator says 2\u00a0+\u00a02\u00a0=\u00a022',
    wrong: '22',                 // the end of the title: the pen draws a ring around it
    labels: ['bug', 'good first issue'],
    body: 'I typed 2\u00a0+\u00a02. My math teacher is worried.',
    difficulty: 'easy',
    summary: 'The app puts the two numbers side by side. It should add them.',
    firstSteps: [
        'Try 2\u00a0+\u00a02 in the app.',
        'Find the code that reads the numbers.',
        'Write down what it should do with them.',
    ],
    // One entry per step of the hint ladder. None of them is the fix.
    hints: [
        { gives: 'Where to look.', text: 'Find where the app reads the two numbers. Does it see them as numbers, or as text?',
            phone: 'Find the code that runs when you press the = button. Which two values does it use?' },      // the first screen's hint is still close by there
        { gives: 'What to look for there.', text: 'Try 1\u00a0+\u00a01 too. If the app says 11, what did it do with the two numbers?' },
        { gives: 'A short plan. Still no code.', text: 'First, make sure that the app has two real numbers. Then add them. Then try 2\u00a0+\u00a02 again.' },
    ],
    question: 'What does “as\u00a0text” mean?',
    answer: 'To a computer, text is only characters in a row. Put 2 next to\u00a02 and you get\u00a022. Numbers are different: the computer can add them.',
};
