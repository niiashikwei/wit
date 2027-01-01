/**
 * The Product port: the seam between Wit's store and the AI coding products whose activity it reads.
 * Each product is an adapter in the registry (registry.ts): Claude Code's transcript reader is the
 * first; the others read their own logs and chats (sources) into the same store, every row tagged
 * with the product it came from. Adding a product is one more adapter; nothing else changes.
 */
                                                

/** The AI coding product a piece of data came from. */
                                                                                                          

/** Each product's name as people know it. */
export const PRODUCT_LABEL                         = {
  "claude-code": "Claude Code",
  cursor: "Cursor",
  windsurf: "Windsurf",
  codex: "Codex CLI",
  "gemini-cli": "Gemini CLI",
  aider: "Aider",
  copilot: "GitHub Copilot",
};
/** A product's name as people know it; one with no name yet is named by its id. */
export const productLabel = (family        )         => PRODUCT_LABEL[family          ] ?? family;

/** Where to look: the project, and the user's home folder (where every product keeps its data). */
                                 
               
               
                                                                 
                       
     
                                                                                               
                                                                   
     
                    
 

/** One AI coding product: reads what it recorded since the last read into the store. */
                          
                 
     
                                                                                              
                                                                                             
     
                     
                                                                                           
                                                        
 

/** One model reply's token use. Input excludes cache reads and writes, which are counted apart. */
                             
                  
                    
             
                       
                
                 
                    
                     
                                                            
                       
                                                                         
                        
 

/** A call the agent made to a tool. */
                           
             
                  
             
                 
                                                              
                    
                     
                      
 

/** The events a product's log line or document can produce. */
                         
                                        
                                    
                                                                  
                                                                                
                                                                                                                                              
                                                                                     
                                                                                          
                                                                                                                               

                             
                                     
     
                                                                                                   
                                                                                                    
                                                                                                
     
                   
                                                                                                                       
                                      
 

/** An append-only log a product writes, with the parser for its lines: read on from where the last read stopped, the parser resumed. */
                             
                 
               
                     
 

/** A document a product rewrites in place (a JSON chat, a SQLite database): read whole whenever it changes. */
                                 
                   
               
                                                                                                  
                        
                                                                                                                                                           
                        
 

                                                 

/** A product's activity logs for one project. */
                                
                 
                      
 
