import {createRuntimeHandler} from '../payment-release/_server/ks-production-runtime.js';
export const config={api:{bodyParser:false}};
export default createRuntimeHandler('webhook');
