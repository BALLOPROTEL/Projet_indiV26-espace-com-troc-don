// Fixed-destination S3 TCP relay, synthetic hosted CI qualification only.
// No credentials, dynamic destinations, HTTP parsing or body logging.
package main

import (
 "io"
 "log"
 "net"
 "net/http"
 "os"
 "time"
)

func relay(client net.Conn) {
 defer client.Close()
 upstream, err := net.DialTimeout("tcp", "minio:9000", 5*time.Second)
 if err != nil { return }
 defer upstream.Close()
 // Bound a connection's lifetime. Keep both stream directions intact.
 deadline := time.Now().Add(5*time.Minute)
 _ = client.SetDeadline(deadline)
 _ = upstream.SetDeadline(deadline)
 done := make(chan struct{})
 go func() {
   defer close(done)
   _, _ = io.Copy(upstream, client)
   if tcp, ok := upstream.(*net.TCPConn); ok { _ = tcp.CloseWrite() }
 }()
 _, _ = io.Copy(client, upstream)
 if tcp, ok := client.(*net.TCPConn); ok { _ = tcp.CloseWrite() }
 <-done
}

func main() {
 if len(os.Args)==2 && os.Args[1]=="healthcheck" {
   c:=http.Client{Timeout:3*time.Second, CheckRedirect:func(*http.Request, []*http.Request) error {return http.ErrUseLastResponse}}
   res,err:=c.Get("http://127.0.0.1:9000/")
   if err!=nil { os.Exit(1) }
   _=res.Body.Close()
   if res.StatusCode!=http.StatusForbidden { os.Exit(1) }
   return
 }
 if len(os.Args)!=1 { os.Exit(2) }
 listener,err:=net.Listen("tcp","0.0.0.0:9000")
 if err!=nil { log.Fatal("listen failed") }
 defer listener.Close()
 slots:=make(chan struct{},128)
 for {
   conn,err:=listener.Accept()
   if err!=nil { log.Fatal("accept failed") }
   select {
     case slots<-struct{}{}:
       go func(){defer func(){<-slots}();relay(conn)}()
     default: _=conn.Close()
   }
 }
}
