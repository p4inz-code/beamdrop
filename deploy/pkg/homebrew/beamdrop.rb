cask "beamdrop" do
  version "6.0.0"
  sha256 "REPLACE_POST_FINAL_RELEASE_SHA256"

  url "https://github.com/p4inz-code/beamdrop/releases/download/v#{version}/BeamDrop-#{version}-arm64.dmg"
  name "BeamDrop"
  desc "Zero-cloud 1 TB local file transfer and studio pipeline suite"
  homepage "https://p4inz-code.github.io/beamdrop/"

  app "BeamDrop.app"
end
