$ErrorActionPreference = "Stop"
$env:JAVA_TOOL_OPTIONS='-Duser.home="c:\Users\Asus\Desktop\NV PFE"'
$out = 'c:\Users\Asus\Desktop\NV PFE\backend\backend-live.stdout.log'
$err = 'c:\Users\Asus\Desktop\NV PFE\backend\backend-live.stderr.log'
Set-Content -Path $out -Value ''
Set-Content -Path $err -Value ''
cmd.exe /c '"C:\Maven\apache-maven-3.9.14\bin\mvn.cmd" spring-boot:run -o' 1>> $out 2>> $err
