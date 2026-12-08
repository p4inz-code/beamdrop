cask "beamdrop" do
  version "3.0.0"
  sha256 :no_check

  url "https://github.com/p4inz-code/beamdrop/releases/download/v#{version}/BeamDrop-#{version}-arm64.dmg"
  name "BeamDrop"
  desc "Offline-first local Wi-Fi and USB file & video transfer up to 256 GB"
  homepage "https://github.com/p4inz-code/beamdrop"

  app "BeamDrop.app"
end
