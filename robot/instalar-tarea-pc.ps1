# Instala en Windows la tarea que revisa Walmart y Bodega Aurrera desde esta PC
# (esas tiendas bloquean a los servidores en la nube). Corre a las 9:00 y a las 19:00;
# si la PC estaba apagada, corre en cuanto se prenda. No necesita permisos de administrador.
# Para quitarla:  Unregister-ScheduledTask -TaskName "Mis Finanzas - Robot de precios" -Confirm:$false
$ErrorActionPreference = 'Stop'
$robot = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = (Get-Command node).Source
$log = Join-Path $robot 'robot-pc.log'
$cmd = "`"$node`" `"$robot\robot.mjs`" --stores walmart,bodega >> `"$log`" 2>&1"

$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless cmd.exe /c $cmd" -WorkingDirectory (Split-Path -Parent $robot)
$triggers = @(
  (New-ScheduledTaskTrigger -Daily -At 9:00am),
  (New-ScheduledTaskTrigger -Daily -At 7:00pm)
)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Mis Finanzas - Robot de precios' -Action $action -Trigger $triggers -Settings $settings `
  -Description 'Revisa precios de Walmart y Bodega Aurrera para la app Mis Finanzas.' -Force | Out-Null
Write-Output "Tarea instalada. Registro en: $log"
