/**
 * Environment configuration and startup validation.
 */

/**
 * Validates environment variables according to application requirements.
 *
 * @param {Record<string, string | undefined>} [env=process.env] - Environment variables object.
 * @param {Object} [options={}] - Validation options.
 * @param {string[]} [options.required=[]] - List of required variable names.
 * @returns {{ valid: boolean, errors: string[], port: number }}
 */
function validateEnv(env = process.env, options = {}) {
  const errors = [];
  const required = options.required || [];

  for (const name of required) {
    const val = env[name];
    if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) {
      errors.push(`Missing required environment variable: ${name}`);
    }
  }

  let port = 3000;
  if (env.PORT !== undefined && env.PORT !== null && env.PORT !== '') {
    const trimmed = String(env.PORT).trim();
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      errors.push(`Invalid PORT: "${env.PORT}". PORT must be an integer between 1 and 65535.`);
    } else {
      port = parsed;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    port
  };
}

/**
 * Validates environment variables for application startup.
 * Halts startup and logs errors if validation fails.
 *
 * @param {Record<string, string | undefined>} [env=process.env]
 * @param {Object} [options={}]
 * @param {boolean} [options.exitOnError=true]
 * @param {string[]} [options.required=[]]
 * @returns {{ valid: boolean, errors: string[], port: number }}
 */
function validateStartup(env = process.env, options = {}) {
  const result = validateEnv(env, options);
  if (!result.valid) {
    const message = [
      'Startup validation failed:',
      ...result.errors.map(err => `  - ${err}`)
    ].join('\n');

    if (options.exitOnError !== false) {
      console.error(message);
      process.exit(1);
    } else {
      throw new Error(message);
    }
  }
  return result;
}

module.exports = {
  validateEnv,
  validateStartup
};
