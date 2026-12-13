import { ApiError } from '../utils/apiResponse.js';
import { ARABIC_MESSAGES } from '../validation/common.js';

const OPTIONS = {
  abortEarly: false,
  convert: true,
  messages: ARABIC_MESSAGES,
  errors: { wrap: { label: false } },
};

/**
 * Validates and normalises request parts before the handler runs:
 *   router.get('/:id', validate({ params: idParams, query: listQuery }), handler)
 * - body and params reject unknown keys (a client sending `roles` or `patientId` where it may not
 *   gets 400, not silent acceptance);
 * - query drops unknown keys, so extra parameters are ignored as before;
 * - a part without a schema is not checked.
 * The validated (converted, defaulted) values replace req.params / req.query / req.body.
 * Note for an Express 5 upgrade: req.query becomes a getter there; read validated values from
 * req.valid instead.
 */
export function validate({ params, query, body } = {}) {
  const parts = { params, query, body };
  const middleware = (req, _res, next) => {
    req.valid = {};
    for (const [part, schema] of Object.entries(parts)) {
      if (!schema) continue;
      const input = req[part] ?? {};
      const { error, value } = schema.validate(input, { ...OPTIONS, stripUnknown: part === 'query' });
      if (error) {
        const details = error.details.map((d) => ({ in: part, field: d.path.join('.'), message: d.message }));
        return next(new ApiError(400, details[0].message, 'validation_failed', details));
      }
      req[part] = value;
      req.valid[part] = value;
    }
    return next();
  };
  middleware.validates = Object.keys(parts).filter((k) => parts[k]); // lets a test check every route
  return middleware;
}
