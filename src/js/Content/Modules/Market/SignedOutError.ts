/** Nothing was sent, Steam needs the session of someone who is signed in */
export default class SignedOutError extends Error {

    constructor() {
        super("You're signed out. Sign in, then reload this page.");
        this.name = "SignedOutError";
    }
}
