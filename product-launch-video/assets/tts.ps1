Add-Type -A System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('Microsoft Zira Desktop'); $s.Rate = 0
$s.SetOutputToWaveFile("$PSScriptRoot\english.wav")
$s.Speak((Get-Content "$PSScriptRoot\english.txt" -Raw)); $s.Dispose()
