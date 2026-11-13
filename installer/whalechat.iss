; 鲸聊 WhaleChat 安装包脚本（Inno Setup 6）
; 编译：ISCC.exe installer\whalechat.iss
; 产物：dist\WhaleChatSetup-<版本>.exe

#define MyAppName "鲸聊 WhaleChat"
#define MyAppVersion "0.1.0"
#define MyAppPublisher "Alvin"
#define MyAppExeName "whale_chat_desktop.exe"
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
SetupIconFile=..\apps\desktop\windows\runner\resources\app_icon.ico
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

[Files]
Source: "..\apps\desktop\build\windows\x64\runner\Release\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\plugins\dsh-whale-chat\*"; DestDir: "{app}\plugins\dsh-whale-chat"; Excludes: "test\*"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon
Name: "{group}\{#MyAppName} · DSH 桥"; Filename: "{app}\plugins\dsh-whale-chat\start-bridge.cmd"; WorkingDir: "{app}\plugins\dsh-whale-chat"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{cmd}"; Parameters: "/c taskkill /IM {#MyAppExeName} /F"; Flags: runhidden; RunOnceId: "KillApp"

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    // 清掉开机自启项（数据目录 %APPDATA%\WhaleChat 保留，避免误删聊天记录）
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'WhaleChat');
  end;
end;
