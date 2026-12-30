/**
 * The site's addresses. Testing runs beside the real site, under names of its own:
 *
 *               public             admin console
 *   production  easystay.in        admin.easystay.in
 *   UAT         uat.easystay.in    uat.admin.easystay.in
 */

/** For next.config.ts, which matches hosts by pattern. Both must agree with the functions below. */
export const ADMIN_HOST_PATTERN = "(?:uat\\.)?admin\\..*";
export const UAT_HOST_PATTERN = "uat\\..*";

/** Whether a host (a port may follow) serves the admin console, and nothing else. */
export const isAdminHost = (host: string) => /^(?:uat\.)?admin\./i.test(host);

/** The testing site and its console. */
export const isUatHost = (host: string) => /^uat\./i.test(host);

/** The admin console beside a public origin: https://uat.easystay.in → https://uat.admin.easystay.in. */
export const adminOrigin = (site: string) => site.replace(/^(https?:\/\/)(?:www\.)?(uat\.)?/i, (_, proto: string, uat = "") => `${proto}${uat}admin.`);
