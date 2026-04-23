@echo off
set "JAVA_TOOL_OPTIONS=-Duser.home=\"c:\Users\Asus\Desktop\NV PFE\""
call "C:\Maven\apache-maven-3.9.14\bin\mvn.cmd" spring-boot:run -o 1>>"c:\Users\Asus\Desktop\NV PFE\backend\backend-live.stdout.log" 2>>"c:\Users\Asus\Desktop\NV PFE\backend\backend-live.stderr.log"
