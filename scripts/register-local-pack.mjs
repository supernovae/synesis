import { localPackRetrieval } from './local-pack-retrieval.mjs';
import { setRetrievalClient } from '../base/planner-ts/dist/src/pipeline.js';

const { HOST, SYNESIS_LOCAL_PACK_LIBRARY, SYNESIS_LOCAL_PACK_ID, SYNESIS_LOCAL_PACK_VERSION } = process.env;
if (HOST !== '127.0.0.1') throw new Error('Local source-pack retrieval is restricted to the loopback launcher');
setRetrievalClient(localPackRetrieval(SYNESIS_LOCAL_PACK_LIBRARY, SYNESIS_LOCAL_PACK_ID, SYNESIS_LOCAL_PACK_VERSION));
