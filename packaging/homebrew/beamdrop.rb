cask "beamdrop" do
  version "4.1.3"
  sha256 :no_check

  url "https://github.com/p4inz-code/beamdrop/releases/download/v#{version}/BeamDrop-#{version}-arm64.dmg"
  name "BeamDrop"
  desc "Offline-first 1 TB local Wi-Fi/USB file transfer & BeamStream live local streaming"
  homepage "https://github.com/p4inz-code/beamdrop"

  app "BeamDrop.app"
end
