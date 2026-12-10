/**
 * Wit's only network module (PRIV-5, DISC-5): a GET of a JSON document from one of four public
 * registries, over HTTPS, with no credentials or cookies, no redirects, a generic user agent and a
 * 10-second timeout. Only Scan uses it, and only when you ask; no hook can import it (PRIV-3), and
 * a test checks no other module reaches the network. What it asks is Wit's own fixed vocabulary of
 * topics and public package and repository names, never anything from the project.
 */

export const SCAN_HOSTS = ["registry.modelcontextprotocol.io", "registry.npmjs.org", "api.npmjs.org", "api.github.com"];
export const TIMEOUT_MS = 10_000;

                  
              
                 
                           
 
                              
                
                                  
                      
                    
                      
 
                                                                        
                                                            

/** A GET limited to the allowed hosts over HTTPS; `onRequest` hears of each request made. */
export function httpGet(fetch       , onRequest             = () => {}, hosts           = SCAN_HOSTS)          {
  return async (address) => {
    const url = new URL(address);
    if (url.protocol !== "https:" || !hosts.includes(url.hostname)) throw new Error(`Refused: Wit doesn't ask ${url.host}`);
    onRequest();
    const answer = await fetch(url.href, {
      method: "GET",
      headers: { accept: "application/json", "user-agent": "wit" },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!answer.ok) throw Object.assign(new Error(`${url.hostname} answered ${answer.status}`), { status: answer.status });
    return answer.json();
  };
}
