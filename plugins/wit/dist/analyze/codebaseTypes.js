                                                    
                                                       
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
                                                              
                                                                   

                             
                                                     
               
                
               
                    
                  
                               
                                                            
                                                               
                   
                                                           
                                                         
                                                          
                                                         
 
                                                                                                           
/** `muted`: Now's flag for this very cycle or break is muted (ARCH-31); it still counts. */
                                                                         
                                                                                                               
                                                                                                                                                        
/** Where to break a cycle: its lightest edge, with the first import line (null between folders). */
                                                                                       
                          
                    
                                    
                                                    
                   
                                                
                                                           
                                                                   
                                                                                                                        
                                                     
                                                                                                                        
 

/** The Map's families of flags in Now (ARCH-22): what the code scan, git and the rules give a file; SOLID's L and I (2.14, ARCH-30) from the design proxies. */
                                                                                                           
/** A flag on a file: its family, whether it was observed or is only likely, and `muted` when every flag of Now's behind it is muted (ARCH-31). */
                                                                               
/** A file on the Map (ARCH-11): HEAD's path and blob bytes, the group (module or part) it is drawn in, the scan's
 *  figures (null when the scan didn't read it), churn in the range, line coverage, the AI product of the newest
 *  commit that changed it (null: no AI mark) and its flags in family order. */
                          
                                                               
                                                                                                             
                   
 
/** An entity on the Map (ARCH-36): its focus key (`api:` or `db:` then its display key), root, kind, the label its
 *  cell shows and the focus above it (its root, or a column's table). */
                                                                                                                                                                                                     
/** A type's DDD role as a method carries it (ARCH-37): the role and its confidence (`likely`: conventions alone; `set`: wit.json). */
                                                             
/** The Map's files at a level, the project's other files counted (not code), and how many the cap left out. */
                                                                            
/**
 * A flag in Now as the panel's Mute names it, as a tuple to keep the answer small (PERF-7: a large project has hundreds):
 * its key's rule id, subject paths and symbol name (a symbol's owner is always null in Now), and 1 when it is muted.
 */
                                                                                        
/** HEAD's tree as one ls-tree read gives it (collect/headtree.ts). */
                                                                                                  

                                 
               
                                                
                                                      
                                                                                  
                    
                  
                                                                                                                                                                                                                                                                                                                
                                                                       
                                                     
                  
                          
                                    
                                              
                                                                                           
                                                                                             
                                                        
                                                                                 
                                                
                          
                                                                                                               
                                                                                                          
                                                                                                        
                                                                
                                                                                                                                                                        
                                                             
                                             
    
                                                                                                            
                       
                                                                                                                                                                             
                 
                                                                                                                          
                         
                                                                                                                                                                
                                 
                                                                                                                                       
                         
                                                                                                 
                                                                                                                                                                                      
 

// ---------------------------------------------------------------- (c) renderers (web/src/code/*.js, pure)
// treemap(nodes: {id,label,value,colorValue}[], box:{w,h}) -> {id,x,y,w,h}[]   squarified
// layered(nodes: string[], edges: Edge[]) -> {id,x,y,layer}[] + routed edges    SCC condensation, barycentre
// matrix(nodes, edges) -> rows for an accessible table
// render*(...) -> HTML/SVG string; escapes every string; never mutates input
