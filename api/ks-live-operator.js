import {createRuntimeHandler} from '../payment-release/_server/ks-production-runtime.js';
import {createRecoveryOperatorRoute,combineOperatorHandlers,recoveryDependencies} from '../payment-release/_server/ks-confirmation-recovery-route.js';
export default combineOperatorHandlers(createRuntimeHandler('operator'),createRecoveryOperatorRoute({dependencies:recoveryDependencies}));
