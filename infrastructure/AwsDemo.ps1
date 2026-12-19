param([ValidateSet('check','deploy','activate','publish','alerts','cleanup','review','review-stack')][string]$Action='check',
      [switch]$Hosting,[switch]$AccountOwnerApproved,[switch]$PermissionsAndCreditsVerified,[switch]$Cached,[switch]$ReusePackage)
$ErrorActionPreference='Stop'
$named = @(aws configure list-profiles --no-cli-pager | Where-Object { $_ -ne 'default' })
if ($named.Count -ne 1) { throw 'Expected one configured named profile.' }
$chosen=$named[0]
if ((aws configure get region --profile $chosen) -ne 'ap-south-1') { throw 'Expected Mumbai.' }
$previous=$env:AWS_PROFILE
try {
    $env:AWS_PROFILE=$chosen
    if ($Action -in @('review', 'review-stack')) {
        $reviewArgs=@('--validate')
        if ($Action -eq 'review-stack') { $reviewArgs+='--published-stack' }
        & "$PSScriptRoot\..\backend\.venv\Scripts\python.exe" "$PSScriptRoot\review_iam.py" @reviewArgs
        if ($LASTEXITCODE -ne 0) { throw 'IAM review incomplete. Have the administrator validate the local drafts.' }
        return
    }
    $arguments=@($Action)
    if ($Hosting) { $arguments+='--hosting' }
    if ($ReusePackage) { $arguments+='--reuse-package' }
    if ($Cached) { $arguments+='--cached' }
    if ($AccountOwnerApproved) { $arguments+='--approved' }
    if ($PermissionsAndCreditsVerified) { $arguments+='--permissions-and-credits-verified' }
    & "$PSScriptRoot\..\backend\.venv\Scripts\python.exe" "$PSScriptRoot\deploy.py" @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Read the check results above. Verify stack status before retrying.' }
} finally {
    $env:AWS_PROFILE=$previous
}
