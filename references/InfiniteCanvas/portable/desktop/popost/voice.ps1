$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $voices = $voice.GetInstalledVoices() | Where-Object { $_.Enabled }
    $lines = Get-Content -LiteralPath 'lines.json' -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($line in $lines) {
        $language = if ($line.text -match '[\u3400-\u9fff]') { 'zh' } else { 'en' }
        $match = $voices | Where-Object { $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $language } | Select-Object -First 1
        if (!$match) { throw 'Missing speech voice' }
        $voice.SelectVoice($match.VoiceInfo.Name)
        $voice.SetOutputToWaveFile([IO.Path]::GetFullPath(('narration-' + [int]$line.index + '.wav')))
        $voice.Speak([string]$line.text)
        $voice.SetOutputToNull()
    }
} finally {
    $voice.Dispose()
}
