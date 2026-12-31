/** What the user picked on this page. Kept until the tab is closed, also when another page is opened in it. */
export function restoreChoices<T extends object>(key: string, defaults: T): T {
    try {
        return {...defaults, ...JSON.parse(sessionStorage.getItem(key) ?? "{}")};
    } catch (e) {
        console.error(e);
        return defaults;
    }
}

export function saveChoices(key: string, choices: object): void {
    try {
        sessionStorage.setItem(key, JSON.stringify(choices));
    } catch (e) {
        console.error(e);
    }
}
