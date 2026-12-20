export const liveAdminFulfillmentEnabled:boolean;
export type Review={attemptId:string;ownerId:string;reviewDigest:string;costUnits:string;balanceUnits:string;confirmation:string;mayDispatch:false};
export function reviewApproval(review:Review,confirmation:string):Omit<Review,'mayDispatch'>;
export type OperatorResult = {attemptId:string;ownerId:string} | Review | {approvalToken:string;expiresAt:string} | {state:string;replayed:boolean} | {status:string};
export function operatorRequest(options:Record<string,unknown>):Promise<OperatorResult>;
