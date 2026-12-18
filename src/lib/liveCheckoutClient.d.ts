export type NewOrder={plan:string;connections:number;interval:string;price:number};
export function checkedNewOrder(state:unknown):NewOrder|null;
export function requestVerifiedCheckout(options:Record<string,unknown>):Promise<void>;

export function requestPaidChoiceCheckoutRehearsal(options:Record<string,unknown>):Promise<void>;
