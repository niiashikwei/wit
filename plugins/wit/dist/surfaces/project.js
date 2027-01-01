/**
 * What every surface shares, as a leaf: the watched project, the shape of a tool (one question the
 * API, the MCP server and the page answer), and how a product named in a question is read. It
 * imports types only, so api.ts and the tool modules it lists can both import it without a cycle.
 */
                                                
                                                       
                                               
                                                   
                                                   
                                                       

/** One watched project: its store, what it defines, and when it was last read. */
                          
               
                   
               
                
                 
                                                     
                       
                                                          
                 
                                                              
                 
                                             
                            
                  
                                                        
                        
                                                                                                               
                   
                                             
              
                                                                                                                                 
               
                                                                                                
                      
 

                       
               
                      
                                       
     
                                                                                                
                                                                                                     
                
     
                                   
                                                                                                            
                                                                                               
     
                                                                                                    
                                                                          
     
                  
                                                                                                  
              
     
                                                                                                                  
                                                                                                     
     
                                                                        
                                                                                                                                                                                               
             
 

/** Every tool's `project` input: the one schema for it. */
export const PROJECT_PROP = { type: "string", description: "The project's folder; default the one Wit was started in." };

/**
 * A product named in a question (the lens, a compare side): a product id such as claude-code or
 * gemini-cli, else null. The one check for every surface.
 */
export function productInput(v         )                {
  return typeof v === "string" && /^[a-z][a-z-]{1,30}$/.test(v) ? v : null;
}
