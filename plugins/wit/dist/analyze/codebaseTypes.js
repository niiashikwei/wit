                                                    
/**
 * The Code view's shared shapes (ARCH-1..ARCH-14): what the scanner adds per file, how imports resolve,
 * and the wit_codebase answer the view draws. Types only: the scanner (analyze/code), the analysis
 * (analyze/architecture.ts) and the renderers (web/src/code) all code against these.
 */

// ---------------------------------------------------------------- (a) scanner output, added to FileScan
                                                                                           
/** One import as written: the specifier text, never resolved here (the scanner is per file and pure). */
                                                                                                                                      
                                                                                                                                                             
/** A declared type-like symbol (functions stay in FnScan; exported top-level functions appear here as kind "function"). */
                                                                                             
// FileScan gains: imports: ImportScan[]; symbols: SymbolScan[]

// ---------------------------------------------------------------- (a) resolution and store rows
/** Pure: map a specifier to a tracked repo file, or to an external package name. */
                                                                                                                           // null: unresolvable relative path
                              
                                                                          
                                                                        
                           
                                                              
  
// table code_imports(path, target, spec, line, kind, external)   primary key (path, line, spec)
// table code_symbols(path, name, kind, line, exported)           primary key (path, line, name)

// ---------------------------------------------------------------- (b) analysis, the wit_codebase answer
                                                              
                                                                   

                             
                                                     
               
                
               
                    
                  
                               
                                                            
                                                               
                   
                                                           
                                                         
                                                          
                                                         
 
                                                                                                           
                                                           
                                                                                                 
                                                                                                                               
/** Where to break a cycle: its lightest edge, with the first import line (null between folders). */
                                                                                       
                          
                    
                                    
                                                    
                   
                                                
                                                           
                                                                   
                                                                                                                        
                                                     
                                                                                                                        
 

                                 
               
                                                
                                                      
                                                                                  
                    
                  
                                                                                                                                                                                                                                        
                                                                       
                                                     
                  
                          
                                    
                                              
                                                                                           
                                          
                                                        
                                                                                 
                                                
                          
                                                                                                          
                                                             
                                             
    
                                                                                                                                                                
 

// ---------------------------------------------------------------- (c) renderers (web/src/code/*.js, pure)
// treemap(nodes: {id,label,value,colorValue}[], box:{w,h}) -> {id,x,y,w,h}[]   squarified
// layered(nodes: string[], edges: Edge[]) -> {id,x,y,layer}[] + routed edges    SCC condensation, barycentre
// matrix(nodes, edges) -> rows for an accessible table
// render*(...) -> HTML/SVG string; escapes every string; never mutates input
