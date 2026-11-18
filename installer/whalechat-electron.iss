; 鲸聊 WhaleChat（Electron 版）安装包脚本
; 编译：ISCC.exe installer\whalechat-electron.iss（npm run package 会自动调用）

#define MyAppName "鲸聊 WhaleChat"
#define MyAppVersion "0.4.1"
#define MyAppPublisher "Alvin"
#define MyAppExeName "WhaleChat.exe"
#define MyAppId "8F3C1B62-5A4D-4E19-9B21-7C5E2D0A4F31"

[Setup]
AppId={{{#MyAppId}}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\WhaleChat
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=WhaleChatSetup-{#MyAppVersion}
SetupIconFile=..\apps\desktop-ui\assets\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[InstallDelete]
; 老版本是 Flutter 构建的 whale_chat_desktop.exe，升级时清掉
Type: files; Name: "{app}\whale_chat_desktop.exe"
Type: filesandordirs; Name: "{app}\data"
Type: filesandordirs; Name: "{app}\plugins"

[Files]
Source: "..\build\WhaleChat-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon
Name: "{group}\{#MyAppName} · DSH 桥"; Filename: "{app}\resources\plugins\dsh-whale-chat\start-bridge.cmd"; WorkingDir: "{app}\resources\plugins\dsh-whale-chat"

[Run]
; 防火墙规则不在安装时加（安装器是普通权限，netsh 会失败弹窗），
; 改由应用内的「设置 → 开放端口」按钮按需申请管理员。
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{cmd}"; Parameters: "/c taskkill /IM {#MyAppExeName} /F"; Flags: runhidden; RunOnceId: "KillApp"

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'WhaleChat');
  end;
end;
