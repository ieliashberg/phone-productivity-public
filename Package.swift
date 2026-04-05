// swift-tools-version: 5.10

import PackageDescription

let package = Package(
    name: "PhoneProductivityNative",
    platforms: [
        .macOS(.v13),
        .iOS(.v15)
    ],
    products: [
        .library(
            name: "PhoneProductivityNative",
            targets: ["PhoneProductivityNative"]
        )
    ],
    targets: [
        .target(
            name: "PhoneProductivityNative",
            path: "PhoneProductivity/Shared"
        ),
        .testTarget(
            name: "PhoneProductivityNativeTests",
            dependencies: ["PhoneProductivityNative"],
            path: "Tests/PhoneProductivityNativeTests"
        )
    ]
)
