export interface CardMenuItem {
    text: string,
    run: () => void
}

/** The actions behind "More" on a badge page. Each one comes from the component that also shows its progress and errors. */
export default class CardMenu {

    #sources: Array<{order: number, getItems: () => CardMenuItem[]}> = $state.raw([]);

    /** @returns Takes them out again */
    add(order: number, getItems: () => CardMenuItem[]): () => void {
        const source = {order, getItems};
        this.#sources = [...this.#sources, source].sort((a, b) => a.order - b.order);
        return () => {
            this.#sources = this.#sources.filter(other => other !== source);
        };
    }

    get items(): CardMenuItem[] {
        return this.#sources.flatMap(({getItems}) => getItems());
    }
}
