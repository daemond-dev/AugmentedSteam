/** Steam answered and didn't do it, the message is Steam's own */
export default class RefusedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "RefusedError";
    }

    /** Failures come with an error status and a message, or with nothing usable at all */
    static async fromResponse(response: Response): Promise<RefusedError|null> {
        try {
            const {message} = await response.json();
            return typeof message === "string" && message !== "" ? new RefusedError(message) : null;
        } catch {
            return null;
        }
    }
}
