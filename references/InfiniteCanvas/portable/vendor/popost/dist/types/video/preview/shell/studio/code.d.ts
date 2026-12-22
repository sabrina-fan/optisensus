import type { Store } from '../app';
import type { EditActions } from '../edit/controller';
export declare const createCodeEditor: (store: Store, edit: EditActions) => {
    root: HTMLElement;
    flush(): Promise<boolean>;
};
