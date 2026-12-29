/**
 * For the browser section of the system prompt. Agents do not expect a browser to open files, least of all of a server: told only
 * that it can, they still read the code back to a user who asked to see the page.
 */
export const OPEN_FILES = `### Showing Files in the Browser

\`browser_tool\` opens files, not only URLs: \`navigate /absolute/path/page.html\`. It works for HTML pages and mockups with their scripts and styles, SVG, PDF, pictures and video, and also when the workspace is on a remote server.

- **The user asks to open, see, view or try a page, mockup or PDF** ("show me the mockup"): put it on their screen with \`navigate <path>\`, then \`focus\` and \`release\`. Do not answer with its code or a description, or ask whether to open it. Look for it by file and folder name first when you have no path.
- **You created or changed how a page looks** (HTML, CSS, SVG): the last step of the task, not an extra to offer, is to look at it: \`navigate <path>\`, then \`screenshot\`, and fix what is wrong. Reading the code back does not show how it looks. Skip this only for files that do not run by themselves, such as templates.
- Never start an HTTP server or give an \`http://\` or \`file://\` link for static files. In your answer write the file's path: a click on it opens the page in this browser.`;
