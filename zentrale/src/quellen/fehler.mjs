/** An error the other side can do something about; its text is meant for the owner and names no file. */
export class Quellenfehler extends Error { constructor(art, text) { super(text ?? art); this.art = art; } }
