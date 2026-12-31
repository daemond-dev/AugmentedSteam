import Background from "@Core/Background";
import {EAction} from "@Background/EAction";

export default class CacheApiFacade {

    /** @param steamId The account that comes next, null when nobody is signed in. Without it, it's the one that was saved last. */
    static clearCache(isManual: boolean, steamId?: string|null): Promise<void> {
        return Background.send<void>(EAction.CacheClear, {isManual, steamId});
    }
}
